import settings from "./config.json" with { type: "json" };
import { publicControl, roomObject } from "./room.mjs";
import { coordinates, pack, side } from "./camera.js";

const config = settings.world;
const categories = {
	w: "wall",
	r: "road",
	pb: "power",
	p: "portal",
	s: "source",
	m: "mineral",
	c: "controller",
	k: "keeper",
	d: "deposit",
};

// 地图流只传格子与类别；账号 id 不进入浏览器。
export function mapPoints(data, user) {
	const result = {};
	for (const [key, points] of Object.entries(data)) {
		if (!Array.isArray(points) || !points.length) continue;
		const kind = Object.hasOwn(categories, key) ? categories[key] : key === user ? "mine" : "other";
		for (const pos of points) {
			if (!Array.isArray(pos) || !pos.slice(0, 2).every(Number.isInteger)) continue;
			const [x, y] = pos;
			if (x >= 0 && x <= settings.maxRoomCoord && y >= 0 && y <= settings.maxRoomCoord)
				(result[kind] ??= []).push(pack(x, y));
		}
	}
	return result;
}

export function ownedDetail(target, name) {
	const data = target.stream.room(name, target.details.get(name));
	const flags = target.stream.flags(name) ?? target.latest.flags?.filter((f) => f.room === name);
	return { ...data, flags, owned: true, globalQueued: target.latest.spawn?.queued };
}

// 缓存在账号连接内。视口拖动只留下最近的请求，已离开视口的房间不会继续排队。
export function createWorld(target, get) {
	const cache = new Map();
	const queue = new Set();
	let active = 0,
		clock;
	function enqueue(entry) {
		if (!entry.pending) {
			entry.pending = new Promise((resolve) => {
				entry.done = resolve;
			});
			queue.add(entry);
		}
	}
	function finish(entry) {
		entry.done?.();
		delete entry.pending;
		delete entry.done;
		delete entry.direct;
	}
	function pump() {
		while (active < config.fetchParallel && queue.size) {
			const job = queue.values().next().value;
			queue.delete(job);
			if (cache.get(job.name) !== job || (!job.direct && !target.stream.watching(job.name))) {
				finish(job);
				continue;
			}
			active++;
			void load(job).finally(() => {
				finish(job);
				active--;
				pump();
			});
		}
	}
	async function load(entry) {
		const params = new URLSearchParams({ room: entry.name, shard: target.shard });
		try {
			if (!entry.terrain) {
				const data = await get(`/api/game/room-terrain?${params}&encoded=1`);
				const terrain = data.terrain?.[0]?.terrain;
				if (typeof terrain !== "string" || terrain.length !== side ** 2) throw Error("无地形");
				entry.terrain = terrain;
			}
			if (entry.direct || (entry.needsObjects && target.stream.watching(entry.name))) {
				const { objects, users } = await get(`/api/game/room-objects?${params}`);
				if (!Array.isArray(objects)) throw Error("无房间数据");
				entry.activity = objects.filter(
					(o) => o.type === "creep" || o.type === "powerCreep",
				).length;
				entry.sample = {
					name: entry.name,
					tick: target.latest.tick,
					sampledAt: Date.now(),
					...publicControl(objects, users),
					objects: objects.map((o) => roomObject(o, target.userId, undefined, users)),
				};
			}
			entry.retry = 0;
			entry.unavailable = false;
		} catch (error) {
			entry.unavailable = !!error.invalidRoom && !entry.terrain;
			entry.retry = Date.now() + (entry.unavailable ? config.unavailableMs : config.retryMs);
		}
	}
	function read(name, detail, focus, now) {
		if (target.details.has(name)) return ownedDetail(target, name);
		let entry = cache.get(name);
		if (entry) cache.delete(name);
		else entry = { name, retry: 0, createdAt: now };
		cache.set(name, entry);
		if (cache.size > config.cacheRooms) {
			const first = cache.keys().next().value;
			if (queue.delete(cache.get(first))) finish(cache.get(first));
			cache.delete(first);
		}
		if (entry.unavailable && entry.retry > now) return { name, unavailable: true };
		const points = target.stream.points(name);
		const last = entry.sample ?? { name, objects: [] };
		const data = detail ? target.stream.room(name, last, true) : last;
		if (data.stream) {
			entry.activity = data.objects.filter(
				(o) => o.type === "creep" || o.type === "powerCreep",
			).length;
			// 离开实时流后仍保留最后一帧，不退回早期的 HTTP 快照。
			if (last.tick !== data.tick || !entry.sample)
				entry.sample = {
					...data,
					stream: false,
					sampledAt: now,
					visual: undefined,
					flags: undefined,
				};
		}
		const refresh = focus ? config.focusMs : detail ? config.sampleMs : config.quietMs;
		const expired = !data.stream && now - (last.sampledAt ?? 0) > refresh;
		const awaitingMap = !detail && !points && now - entry.createdAt < config.mapGraceMs;
		const needsObjects = expired && (detail || (!points && !awaitingMap));
		if (now >= entry.retry && (!entry.terrain || needsObjects)) {
			entry.needsObjects = needsObjects || !!(entry.pending && entry.needsObjects);
			enqueue(entry);
		}
		const result = {
			name,
			terrain: entry.terrain,
			loading:
				awaitingMap || (!!entry.pending && (!entry.terrain || (needsObjects && !entry.sample))),
			stale: !data.stream && !!entry.retry,
			owned: false,
		};
		if (detail || !points) return { ...data, ...result };
		return { ...result, points };
	}
	// 单房只读请求复用视口队列，不抢占其他浏览器正在使用的订阅。
	async function single(name) {
		if (!coordinates(name)) return null;
		const data = read(name, true, true, Date.now());
		const entry = cache.get(name);
		if (data.owned || data.unavailable || !entry?.pending) return data;
		entry.direct = true;
		const pending = entry.pending;
		pump();
		await pending;
		if (cache.get(name) !== entry) return null;
		return read(name, true, true, Date.now());
	}
	function busyNeighbor(names, focus) {
		let best,
			count = 0;
		for (const name of names) {
			if (name === focus || target.details.has(name)) continue;
			const activity = cache.get(name)?.activity ?? 0;
			if (activity > count) {
				best = name;
				count = activity;
			}
		}
		return best;
	}
	function view(params) {
		const names = (params.get("rooms") ?? "").split(",");
		const focus = params.get("focus"),
			key = params.get("view") ?? "";
		const limit = Number(params.get("limit") ?? config.detailLimit);
		if (
			!/^[a-z0-9-]{1,48}$/i.test(key) ||
			!coordinates(focus) ||
			!names.includes(focus) ||
			names.length > config.maxRooms ||
			!names.every((n) => coordinates(n)) ||
			new Set(names).size !== names.length ||
			!Number.isInteger(limit) ||
			limit < 1 ||
			limit > Math.max(...config.presets)
		)
			return null;
		const known = new Set((params.get("known") ?? "").split(","));
		const samples = (params.get("samples") ?? "").split(",");
		if (target.latest.tick < clock) {
			cache.clear();
			for (const entry of queue) finish(entry);
			queue.clear();
			known.clear();
			samples.length = 0;
		}
		clock = target.latest.tick;
		const now = Date.now();
		const valid = names.filter((name) => {
			const entry = cache.get(name);
			return !entry?.unavailable || entry.retry <= now;
		});
		const detailed = new Set(valid.slice(0, limit));
		target.stream.watchRooms(
			key,
			valid.includes(focus) ? focus : null,
			valid,
			busyNeighbor(detailed, focus),
		);
		const rooms = names.map((name, index) => {
			const room = read(name, detailed.has(name) || name === focus, name === focus, now);
			if (known.has(name)) delete room.terrain;
			if (!room.stream && room.sampledAt && room.sampledAt === Number(samples[index])) {
				delete room.objects;
				room.unchanged = true;
			}
			return room;
		});
		pump();
		return { tick: clock, stale: target.offline, rooms };
	}
	return { view, detail: single };
}
