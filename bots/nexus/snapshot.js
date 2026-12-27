import { roomDetail, operations, empire, pick, publicControl, taskSummary } from "./room.mjs";
import config from "./config.json" with { type: "json" };
import { createMarket } from "./market.mjs";
import { createWorld } from "./world.mjs";

// 不将旧世界、停更或格式不完整的模块样本当成实时数据。
function readRuntime(sample, time) {
	if (
		!Number.isSafeInteger(sample?.tick) ||
		sample.tick > time ||
		time - sample.tick > config.runtimeMaxAgeTicks
	)
		return {};
	const modules = [];
	if (Array.isArray(sample.modules)) {
		for (const row of sample.modules) {
			if (!Array.isArray(row)) continue;
			const [name, cpuLast, runs, errors, skips] = row;
			if (typeof name !== "string" || ![cpuLast, runs, errors, skips].every(Number.isFinite))
				continue;
			modules.push({ name, cpuLast, runs, errors, skips });
		}
	}
	return {
		tick: sample.tick,
		cpuUsed: Number.isFinite(sample.cpuUsed) ? sample.cpuUsed : undefined,
		bucket: Number.isFinite(sample.bucket) ? sample.bucket : undefined,
		modes: sample.modes,
		modules,
		flags: Array.isArray(sample.flags)
			? sample.flags
					.filter(
						(f) =>
							typeof f?.name === "string" &&
							typeof f.room === "string" &&
							[f.x, f.y, f.color, f.secondary].every(Number.isInteger),
					)
					.map((f) => pick(f, "name room x y color secondary"))
			: undefined,
	};
}

function roomSummary(nexus, name, objects, userId, tick, sampledMode) {
	const mine = objects.filter((item) => item.user === userId);
	const controller = mine.find((item) => item.type === "controller");
	if (!controller?.level) return;
	const layout = nexus.layout?.rooms?.[name];
	const rcl = controller.level;
	const progress = controller.progress ?? 0;
	const progressTotal =
		controller.progressTotal || controller.progressMax || config.controllerLevels[rcl] || 0;
	const supply = mine.filter((item) => !item.off && ["spawn", "extension"].includes(item.type));
	const stores = objects.filter(
		(item) =>
			item.type === "container" ||
			(item.user === userId && ["spawn", "extension", "storage", "creep"].includes(item.type)),
	);
	const energy =
		stores.reduce((sum, item) => sum + (item.store?.energy ?? 0), 0) +
		objects
			.filter((item) => item.type === "energy")
			.reduce((sum, item) => sum + (item.energy ?? 0), 0);
	return {
		name,
		mode:
			[nexus.RoomData?.[name]?.mode, nexus.rooms?.[name]?.mode, sampledMode].find((mode) =>
				config.roomModes.includes(mode),
			) ?? (layout?.rushMode ? "rush" : "main"),
		layout: layout?.type,
		autobuild: layout?.autobuild,
		rcl,
		progress,
		progressTotal,
		progressPercent: progressTotal ? (progress / progressTotal) * 100 : 100,
		energy,
		spawnEnergy: supply.reduce((sum, item) => sum + (item.store?.energy ?? 0), 0),
		energyCapacity: supply.reduce(
			(sum, item) => sum + (item.storeCapacityResource?.energy ?? 0),
			0,
		),
		storage: mine.find((item) => item.type === "storage")?.store?.energy ?? 0,
		terminal: mine.find((item) => item.type === "terminal")?.store?.energy ?? 0,
		creeps: mine.filter((item) => item.type === "creep").length,
		hostiles: objects.filter((item) => item.type === "creep" && item.user !== userId).length,
		constructionSites: mine.filter((item) => item.type === "constructionSite").length,
		roads: objects.filter((item) => item.type === "road").length,
		extensions: mine.filter((item) => item.type === "extension").length,
		ticksToDowngrade: Math.max(0, (controller.downgradeTime ?? 0) - tick),
		safeMode: Math.max(0, (controller.safeMode ?? 0) - tick),
		tasks: Object.values(nexus.tasks ?? {}).filter(
			(task) =>
				task.roomName === name && ["available", "leased", "in_progress"].includes(task.status),
		).length,
		spawnCount: mine.filter((item) => item.type === "spawn").length,
		spawning: mine.filter((item) => item.type === "spawn" && item.spawning).length,
	};
}

/** 仅传递看板需要的汇总值，账号认证信息和房间原始对象不进入视图。 */
export async function liveSnapshot(
	nexus,
	snapshot,
	get,
	history,
	cache = new Map(),
	details = new Map(),
	vitals = {},
) {
	const { _id, gcl, money, power, cpu: limit } = await get("/api/auth/me");
	const { time } = await get("/api/game/time");
	if (!_id || !Number.isSafeInteger(time)) throw new Error("无法读取游戏时钟或账号");
	if (time < history.at(-1)?.tick) {
		history.length = 0;
		cache.clear();
	}
	const runtime = readRuntime(nexus.metrics?.runtime, time);
	const roster = Object.values(nexus.units ?? {});
	const names = new Set([
		...Object.keys(nexus.layout?.rooms ?? {}),
		...Object.keys(nexus.RoomData ?? {}),
		...Object.keys(nexus.stats?.rclLevel ?? {}),
		...Object.keys(runtime.modes ?? {}),
		...Object.keys(nexus.rooms ?? {}).filter((name) => nexus.rooms[name].rclTimeline),
		...roster.map((unit) => unit.homeRoom),
	]);
	const rooms = [];
	for (const name of names) {
		if (!/^[WE]\d+[NS]\d+$/.test(name)) continue;
		const params = new URLSearchParams({ room: name, shard: snapshot.shard });
		const { objects, users } = await get(`/api/game/room-objects?${params}`);
		if (!Array.isArray(objects)) throw new Error("无法读取房间对象");
		const room = roomSummary(nexus, name, objects, _id, time, runtime.modes?.[name]);
		if (!room) continue;
		if (!cache.has(name) || cache.get(name).retry <= Date.now()) {
			try {
				const resp = await get(`/api/game/room-terrain?${params}&encoded=1`);
				const terrain = resp.terrain?.[0]?.terrain;
				if (typeof terrain !== "string" || terrain.length !== 2500) throw Error("地形缺失");
				cache.set(name, { terrain });
			} catch {
				cache.set(name, { retry: Date.now() + config.terrainRetryMs });
			}
		}
		const detail = roomDetail(nexus, name, objects, _id, time, cache.get(name)?.terrain, users);
		Object.assign(detail, publicControl(objects, users));
		details.set(name, detail);
		rooms.push({ ...room, ...operations(nexus, name, detail) });
	}
	const energy = rooms.reduce((sum, room) => sum + room.energy, 0);
	for (const key of cache.keys()) if (!details.has(key)) cache.delete(key);
	const produce = rooms.filter((r) => r.mode !== "stop");
	const sourceCount = produce.reduce((sum, r) => sum + (r.structures.source ?? 0), 0);
	const harvestEfficiency =
		sourceCount && produce.every((r) => r.produced != null)
			? produce.reduce((s, r) => s + r.produced, 0) / (config.sourceRate * sourceCount)
			: -1;
	const used = runtime.cpuUsed ?? nexus.stats?.cpu ?? vitals.cpu,
		bucket = runtime.bucket ?? nexus.stats?.bucket ?? nexus.stats?.qos?.bucket ?? vitals.bucket;
	if (time !== history.at(-1)?.tick) history.push({ tick: time, energy, cpu: used, bucket });
	if (history.length > config.sampleCount) history.shift();
	const cpuSamples = history.map((p) => p.cpu).filter(Number.isFinite);
	const byRole = Object.create(null);
	for (const unit of roster) {
		const role = unit.unitCode ?? "unknown";
		byRole[role] = (byRole[role] ?? 0) + 1;
	}
	if (Number.isFinite(gcl)) {
		const level = 1 + Math.floor((gcl / config.gclMultiply) ** (1 / config.gclPower));
		const base = Math.floor(config.gclMultiply * (level - 1) ** config.gclPower);
		const progressTotal = Math.floor(config.gclMultiply * level ** config.gclPower) - base;
		snapshot.gcl = {
			level,
			progress: gcl - base,
			progressTotal,
			percent: ((gcl - base) / progressTotal) * 100,
		};
	}
	const { carryBusyTicks = 0, carryIdleTicks = 0 } = nexus.economy?.accumulators ?? {};
	const samples = carryBusyTicks + carryIdleTicks;
	const stats = nexus.defense?.stats;
	return {
		...snapshot,
		...empire(nexus, time),
		credits: Number.isFinite(money) ? money / config.marketMoneyScale : nexus.stats?.credit,
		power,
		memory: vitals.memory,
		flags: runtime.flags,
		modules: runtime.modules,
		telemetryTick: runtime.tick,
		tick: time,
		generatedAt: Date.now(),
		rooms,
		history,
		cpu: {
			used,
			bucket,
			limit,
			average:
				nexus.stats?.AvgCpuUsed ??
				(cpuSamples.length ? cpuSamples.reduce((s, v) => s + v, 0) / cpuSamples.length : undefined),
		},
		units: { total: roster.length, byRole, remote: roster.filter((unit) => unit.remote).length },
		economy: {
			...snapshot.economy,
			harvestEfficiency,
			energy,
			energyDelta: energy - history[0].energy,
			carryUtilization: samples ? carryBusyTicks / samples : -1,
			reserved: Object.values(nexus.ledger?.reservations ?? {}).reduce(
				(sum, item) => sum + item.amount,
				0,
			),
		},
		defense: {
			...snapshot.defense,
			tier: rooms.some((room) => room.hostiles) ? "alert" : "peace",
			unitsLost: stats?.unitsLost,
			hostilesKilled: stats?.hostilesKilled,
			threatWindows: stats?.threatWindows,
			towerEnergyEma: stats?.towerEnergy?.ema,
			safeModeActivations: nexus.defense?.safeMode?.activationCount,
		},
	};
}

export function setupTarget(target, get, createStream) {
 target.terrain = new Map();
 target.history = [];
 target.market = createMarket(get, target.shard);
 target.stream = createStream(target);
 target.world = createWorld(target, get);
}

export async function updateSnapshot(target, nexus, get, isCurrent) {
	const snapshot = {
		shard: target.shard,
		posture: nexus.global?.posture,
		transitionCount: nexus.global?.transitionCount,
		tasks: taskSummary(nexus.tasks),
		economy: {
			bottleneck: nexus.economy?.diagnosis?.bottleneck,
			overdueReclaimed: nexus.ledger?.overdueCount,
		},
	};
	const details = new Map();
	const data = await liveSnapshot(
		nexus,
		snapshot,
		get,
		target.history,
		target.terrain,
		details,
		target.stream.state().vitals,
	);
	if (!isCurrent()) return;
	const rooms = [...details.keys()];
	target.stream.setRooms(rooms);
	if (!data.flags) {
		const lists = rooms.map(target.stream.flags).filter(Array.isArray);
		if (lists.length) data.flags = lists.flat();
		data.flagsFromRooms = true;
	}
	target.details = details;
	target.latest = data;
	target.offline = false;
}

