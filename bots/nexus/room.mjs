import config from "./config.json" with { type: "json" };

export const pick = (obj, fields) =>
	Object.fromEntries(
		fields
			.split(" ")
			.filter((k) => obj?.[k] != null)
			.map((k) => [k, obj[k]]),
	);
const numeric = (obj) =>
	Object.fromEntries(Object.entries(obj ?? {}).filter(([, v]) => Number.isFinite(v)));
const at = (o) => pick(o, "x y roomName");
const isUnit = (o) => ["creep", "powerCreep"].includes(o.type);
const rows = (items, keys) => Object.values(items ?? {}).map((o) => pick(o, keys));
const active = (task) => ["available", "leased", "in_progress"].includes(task.status);
export function taskSummary(tasks) {
	const counts = {};
	let total = 0,
		history = 0;
	for (const task of Object.values(tasks ?? {})) {
		counts[task.status] = (counts[task.status] ?? 0) + 1;
		if (active(task)) total++;
		else history++;
	}
	return { ...counts, total, history, inProgress: counts.in_progress };
}

const taskFields =
	"id roomName status kind priority assignedTo targetId destId amount resourceType createdAt updatedAt leaseUntil lastProgressTick attempts failureReason";
const objectFields =
	"type x y name structureType mineralType mineralAmount depositType resourceType energy energyCapacity hits hitsMax storeCapacity progress progressTotal level fatigue ageTime cooldown off nextRegenerationTime safeModeAvailable downgradeTime safeMode decayTime nextDecayTime";

export function publicControl(objects, users) {
	const cc = objects.find((o) => o.type === "controller");
	const username = (id) =>
		typeof users?.[id]?.username === "string" ? users[id].username : undefined;
	return {
		owner: username(cc?.user),
		reservedBy: username(cc?.reservation?.user),
		signAuthor: username(cc?.sign?.user),
	};
}

// 原始对象、用户表与单位 Memory 不进入房间 API。
export function roomObject(o, userId, unit, users) {
	const { _id: id } = o;
	const result = { id, ...pick(o, objectFields) };
	if (o.user != null) result.mine = o.user === userId;
	if (o.store) {
		result.store = numeric(o.store);
		result.capacity = o.storeCapacity ?? o.storeCapacityResource?.energy;
	}
	if (o.spawning)
		result.spawning =
			typeof o.spawning === "object" ? pick(o.spawning, "name needTime endTime") : true;
	if (o.type === "controller") {
		result.progressTotal = o.progressTotal || o.progressMax || config.controllerLevels[o.level];
		result.sign = o.sign?.text;
	}
	if (isUnit(o)) {
		if (typeof users?.[o.user]?.username === "string") result.owner = users[o.user].username;
		if (typeof o.actionLog?.say?.message === "string") result.say = o.actionLog.say.message;
		if (result.mine && unit)
			Object.assign(
				result,
				pick(unit, "unitCode homeRoom bornAt remote firstArrivedAt lastTaskChange taskId blocked"),
			);
		result.body = {};
		for (const part of o.body ?? []) {
			const key = part.type;
			if (part.hits > 0) result.body[key] = (result.body[key] ?? 0) + 1;
		}
	}
	if (o.actionLog)
		result.actions = Object.entries(o.actionLog)
			.filter(([, v]) => v)
			.map(([kind, pos]) => ({ kind, ...at(pos) }));
	return result;
}

export function roomDetail(nexus, name, objects, userId, tick, terrain, users) {
	const intel = nexus.rooms?.[name] ?? {},
		layout = nexus.layout?.rooms?.[name] ?? {};
	const units = Object.create(null);
	for (const o of objects) {
		if (o.user !== userId || !isUnit(o)) continue;
		const u = nexus.units?.[o.name];
		units[o.name] = {
			...pick(u, "unitCode homeRoom bornAt remote firstArrivedAt lastTaskChange taskId"),
			blocked: nexus.traffic?.blocked?.[o.name]?.count,
		};
	}
	const tasks = Object.values(nexus.tasks ?? {})
		.filter((t) => t.roomName === name || units[t.assignedTo])
		.map((t) => ({
			...pick(t, taskFields),
			targetPos: t.targetPos && at(t.targetPos),
			destPos: t.destPos && at(t.destPos),
			active: active(t),
		}));
	const plans = Object.fromEntries(
		Object.entries(layout.data ?? {})
			.filter(([, v]) => Array.isArray(v))
			.map(([k, v]) => [k, v.filter(Number.isInteger)]),
	);
	const trunk = layout.trunkRoads?.filter(Number.isInteger) ?? [];
	const hotspots = Object.entries(nexus.traffic?.hotspots ?? {})
		.filter(([key]) => key.startsWith(name + ":"))
		.map(([key, v]) => {
			const [, x, y] = key.split(":");
			return { x: Number(x), y: Number(y), ...pick(v, "freq lastTick") };
		});
	const reservations = Object.values(nexus.ledger?.reservations ?? {})
		.filter((r) => r.roomName === name)
		.map((r) => pick(r, "owner resourceType amount destId createdAt expiresAt"));
	const split = Object.fromEntries(
		Object.entries(intel.harvestSplit ?? {}).map(([id, v]) => [
			id,
			pick(v, "atSource transit waiting"),
		]),
	);
	return {
		name,
		tick,
		terrain,
		plans,
		trunk,
		hotspots,
		tasks,
		reservations,
		split,
		center: layout.center && at(layout.center),
		anchor: layout.landingSpawn ?? plans.spawn?.[0],
		planTick: layout.updatedAt,
		buildLevel: layout.buildLevel,
		timeline: numeric(intel.rclTimeline),
		lastSeen: intel.lastSeen,
		starved: pick(intel.upgradersStarved, "amount tick"),
		worksites: Object.fromEntries(
			Object.entries(intel.worksites ?? {}).map(([id, v]) => [id, at(v)]),
		),
		objects: objects.map((o) => roomObject(o, userId, units[o.name], users)),
	};
}

export function operations(nexus, name, detail) {
	const { objects, plans, trunk } = detail;
	const store = Object.create(null),
		structures = Object.create(null),
		facilities = [];
	const roads = new Set(plans.road ?? []),
		built = new Set();
	for (const o of objects) {
		if (o.mine === false) continue;
		if (o.type === "road") built.add((o.x << 6) | o.y);
		structures[o.type] = (structures[o.type] ?? 0) + 1;
		if (o.store && !["ruin", "tombstone"].includes(o.type)) {
			for (const [key, n] of Object.entries(o.store)) store[key] = (store[key] ?? 0) + n;
			if (!isUnit(o) && !["extension", "spawn"].includes(o.type))
				facilities.push(pick(o, "type x y store capacity cooldown level hits hitsMax"));
		}
	}
	const rates = nexus.ledger?.rates?.[name];
	const auto = nexus.AutoData,
		legacy = nexus.OutMineData?.[name];
	return {
		store,
		structures,
		facilities,
		plannedRoads: plans.road?.length,
		offRoad: plans.road && [...built].filter((p) => !roads.has(p)).length,
		trunk: trunk.length,
		trunkBuilt: trunk.filter((p) => built.has(p)).length,
		plannedExtensions: plans.extension?.length,
		reserved: detail.reservations.reduce((s, r) => s + r.amount, 0),
		produced: rates?.produced?.ema,
		delivered: rates?.delivered?.ema,
		consumed: rates?.consumed?.ema,
		hunger: pick(nexus.ledger?.hunger?.[name], "kind sinceTick deficit lastTick"),
		threat: pick(
			nexus.rooms?.[name]?.threat,
			"score peakScore category lastSeenAt hostileCount reason",
		),
		defendMode: nexus.RoomData?.[name]?.defend_mode,
		industry: pick(
			nexus.StructData?.[name],
			"factory factoryProduct factoryLevel factoryAmount factoryWaitSince powerSpawn powerSpawnMode lab labAmount labAtype labBtype labWaitSince",
		),
		boostLabs: rows(nexus.StructData?.[name]?.boostLabs, "mineral mode"),
		autoLab: numeric(auto?.AutoLabData?.[name]),
		autoFactory: numeric(auto?.AutoFactoryData?.[name]),
		autoPower: numeric(auto?.AutoPowerData?.[name]),
		autoMarket: rows(auto?.AutoMarketData?.[name], "resourceType amount orderType price"),
		limits: Object.entries(nexus.ResourceManage?.[name] ?? {}).map(([res, pair]) => ({
			res,
			target: pair?.[0],
			source: pair?.[1],
		})),
		routes: Object.entries(legacy?.RoadData?.routes ?? {}).map(([target, g]) => ({
			target,
			status: g.status,
			lastCheck: g.lastCheck,
			lengths: Object.values(g.paths ?? {}).map((p) => p.path?.length),
		})),
		mines: pick(legacy, "energy centerRoom highway"),
	};
}

function spawnSummary(spawn, tick) {
	if (!spawn) return;
	const age = tick - spawn.queueTick;
	const fresh =
		Number.isSafeInteger(spawn.queueTick) && age >= 0 && age <= config.runtimeMaxAgeTicks;
	const queue = fresh && spawn.queueByUnit ? numeric(spawn.queueByUnit) : undefined;
	const pending = Object.fromEntries(
		Object.entries(numeric(spawn.pendingSince)).filter(
			([role, since]) =>
				since >= 0 &&
				since <= (spawn.queueTick ?? tick) &&
				(queue ? queue[role] > 0 : spawn.queueTick == null && !role.includes(":")),
		),
	);
	return {
		...pick(spawn, "tick queueDepthPeak"),
		queueTick: fresh ? spawn.queueTick : undefined,
		queue,
		queued: queue && Object.values(queue).reduce((sum, n) => sum + n, 0),
		pending,
		wait: numeric(spawn.waitEma),
		denied: numeric(spawn.denyReasons),
	};
}

export function empire(nexus, tick) {
	return {
		schema: nexus.schemaVersion,
		mode: nexus.mode,
		war: nexus.warmode,
		pixel: nexus.GenPixel,
		strategy: pick(nexus.global?.lastTransition, "from to at reason"),
		spawn: spawnSummary(nexus.spawn?.telemetry, tick),
		diagnosis: pick(
			nexus.economy?.diagnosis,
			"carrierMultiplier upgraderBonus quotaFloorBias updatedAt",
		),
		sends: rows(nexus.economy?.sends, "targetRoom resourceType amount"),
		boosts: rows(nexus.economy?.boosts, "mineral totalAmount"),
		squads: rows(nexus.squads, "id roomName kind members taskKind"),
		expansion: rows(
			nexus.Expand?.plans,
			"id homeRoom homeShard targetRoom desired status created updated",
		),
		autoStart: pick(nexus.AutoData?.RoomAutoStart, "mode layout"),
		remotes: Object.entries(nexus.remotes ?? {}).flatMap(([home, colony]) =>
			Object.entries(colony.rooms ?? {}).map(([room, r]) => ({
				home,
				room,
				...pick(r, "state since reason manual"),
				net: r.estimate?.net,
				measured: r.measured?.netEma,
				paths: Object.values(r.sources ?? {}).map((s) => s.pathLength),
			})),
		),
	};
}
