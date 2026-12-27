import { mountWorld, terrainAt } from "./world.js";
import { decode, pack } from "./camera.js";
import settings from "./config.json" with { type: "json" };
import {
	$,
	$$,
	esc,
	num,
	pct,
	pair,
	pos,
	stock,
	on,
	label,
	bar,
	table,
	facts,
	command,
	actions,
	empty,
	update,
} from "./ui.js";

const tabs = {
	units: "单位",
	tasks: "任务",
	structures: "建筑",
	sites: "工地",
	logistics: "物流",
	layout: "布局",
	race: "冲级分段",
};
const kinds = {
	harvest: "采集",
	carry: "搬运",
	fill_spawn: "孵化池送能",
	upgrade: "升级",
	build: "建造",
	repair: "维修",
	scout: "侦察",
	reserve: "预订",
	claim: "占领",
	defend: "防守",
	retreat: "撤回",
	heal: "治疗",
	boost: "强化",
};
const status = {
	available: "等待",
	leased: "已分配",
	in_progress: "执行中",
	completed: "已完成",
	failed: "失败",
	cancelled: "取消",
};
const kind = (t) => kinds[t?.kind] ?? t?.kind ?? "—";
const tile = (o) => pack(o.x, o.y);
const point = (p) => (p == null ? "—" : pos(decode(p)));
const isUnit = (o) => ["creep", "powerCreep"].includes(o.type);
const isResource = (o) =>
	["source", "mineral", "energy", "tombstone", "ruin", "deposit"].includes(o.type);
const category = (o) =>
	isUnit(o)
		? "unit"
		: isResource(o)
			? "resource"
			: ({ road: "road", constructionSite: "site", flag: "flag" }[o.type] ?? "building");
const nameOf = (o) =>
	o.name ?? (o.type === "constructionSite" ? label(o.structureType) + "工地" : label(o.type));
const range = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const quick = (o, text = nameOf(o)) =>
	`<button class="link" data-tile="${tile(o)}" ${isUnit(o) ? `data-unit="${esc(o.id)}"` : ""}>${esc(text)}</button>`;
const ttl = (o, t) => (o.ageTime ? num(Math.max(0, o.ageTime - t)) : o.spawning ? "孵化中" : "—");
function energy(o) {
	if (o.type === "mineral") return `${o.mineralType} ${num(o.mineralAmount)}`;
	if (o.type === "energy") return `${o.resourceType ?? "energy"} ${num(o.energy)}`;
	if (o.energyCapacity != null) return pair(o.energy, o.energyCapacity);
	if (o.store != null && o.capacity != null) return pair(o.store.energy ?? 0, o.capacity);
	return stock(o.store);
}
function lookup(d) {
	const all = [...d.objects, ...(d.flags ?? []).map((f) => ({ ...f, type: "flag" }))];
	const units = all.filter(isUnit),
		sites = all.filter((o) => o.type === "constructionSite");
	const structures = all.filter((o) => ["building", "road"].includes(category(o)));
	const byId = new Map(all.filter((o) => o.id).map((o) => [o.id, o])),
		byName = new Map(units.filter((u) => u.mine).map((u) => [u.name, u]));
	const tasks = new Map(
		(d.tasks ?? []).filter((t) => t.active && t.assignedTo).map((t) => [t.assignedTo, t]),
	);
	const plan = new Map();
	for (const [type, points] of Object.entries(d.plans ?? {}))
		for (const p of points) {
			if (!plan.has(p)) plan.set(p, []);
			plan.get(p).push(type);
		}
	return {
		all,
		units,
		sites,
		structures,
		byId,
		byName,
		tasks,
		plan,
		controller: all.find((o) => o.type === "controller"),
	};
}
function target(d, l, t, key = "target") {
	const id = t?.[key + "Id"],
		o = l.byId.get(id),
		p = o ?? t?.[key + "Pos"];
	if (!p) return esc(id ?? "—");
	if (p.roomName && p.roomName !== d.name)
		return `<button class="link" data-tile="${tile(p)}" data-destination="${esc(p.roomName)}">${esc(p.roomName + " " + pos(p))} ↗</button>`;
	return quick(p, `${o ? nameOf(o) : ""} ${pos(p)}`);
}
function taskLine(d, l, t) {
	return !t
		? "—"
		: `${esc(kind(t))} · ${target(d, l, t)}${t.destId || t.destPos ? " → " + target(d, l, t, "dest") : ""}`;
}

function inspection(d, l, s) {
	if (s.p == null) return empty("点击格子查看详情，或从下方单位表选择跟踪。");
	const loc = decode(s.p),
		objects = l.all
			.filter((o) => tile(o) === s.p)
			.sort((a, b) => Number(isUnit(b)) - Number(isUnit(a)));
	const plans = l.plan.get(s.p) ?? [];
	const items = objects
		.map((o) => {
			const rows = [];
			if (o.hitsMax) rows.push(["耐久", pair(o.hits, o.hitsMax)]);
			if (o.store || o.energy != null || o.mineralType) rows.push(["能量 / 容量", energy(o)]);
			if (Object.keys(o.store ?? {}).some((k) => k !== "energy"))
				rows.push(["库存", stock(o.store)]);
			if (o.progressTotal) rows.push(["进度", pair(o.progress ?? 0, o.progressTotal)]);
			if (o.cooldown != null) rows.push(["冷却", num(o.cooldown)]);
			if (o.sign) rows.push(["签名", o.sign]);
			if (o.nextRegenerationTime)
				rows.push(["再生", num(Math.max(0, o.nextRegenerationTime - d.tick)) + " t"]);
			if (o.spawning?.name) rows.push(["孵化中", o.spawning.name]);
			if (o.type === "flag") rows.push(["颜色", `${o.color} / ${o.secondary}`]);
			if (isUnit(o))
				rows.push(
					["归属", o.mine ? (o.homeRoom ?? "己方") : (o.owner ?? "非己方")],
					["寿命 / 疲劳", `${ttl(o, d.tick)} / ${num(o.fatigue)}`],
					["有效部件", stock(o.body)],
					["动作", o.actions?.map((a) => a.kind + (a.x != null ? pos(a) : "")).join(" · ") || "—"],
					["堵塞计数", num(o.blocked)],
				);
			const task = o.mine && isUnit(o) ? l.tasks.get(o.name) : null;
			return `<div class="inspection"><strong>${esc(nameOf(o))}</strong> ${isUnit(o) ? `<button class="link" data-track="${esc(o.id)}">${s.follow === o.id ? "停止跟踪" : "跟踪"}</button>` : ""}${facts(rows)}${task ? `<div>${taskLine(d, l, task)} · P${num(task.priority)}</div>` : ""}${o.id ? `<small>${esc(o.id)}</small>` : ""}</div>`;
		})
		.join("");
	const key = Object.keys(d.worksites ?? {}).find((id) => tile(d.worksites[id]) === s.p);
	return `<div class="tools"><strong>${pos(loc)}</strong>${terrainAt(d, s.p)} ${d.owned ? command("flag.create", "在此插旗", { room: d.name, ...loc }) : ""}</div>${plans.length ? `<p class="hint">规划：${plans.map((k) => esc(label(k))).join("、")}${d.trunk.includes(s.p) ? " · 主干" : ""}</p>` : ""}${key ? `<p class="hint">采集工位 · ${target(d, l, { targetId: key })}</p>` : ""}${items || empty("此格没有实体")}`;
}
function race(d) {
	const start = d.timeline[1];
	return (
		table(
			["阶段", "到达 tick", "累计耗时", "达成 / 合格", "进度"],
			Array.from({ length: 8 }, (_, i) => {
				const level = i + 1,
					t = d.timeline[level],
					goal = settings.segmentTargets[level];
				const dt =
					start != null && (t ?? d.tick) <= d.tick && (t ?? d.tick) >= start
						? (t ?? d.tick) - start
						: null;
				const verdict =
					dt == null
						? "缺基准"
						: !goal
							? t != null
								? "已到达"
								: "未到达"
							: dt > goal[1]
								? "超时"
								: t == null
									? "进行中"
									: dt <= goal[0]
										? "达成"
										: "合格";
				return [
					"RCL " + level,
					num(t),
					t == null ? "—" : num(dt),
					goal ? pair(...goal) : "—",
					`<span class="${verdict === "超时" ? "bad" : verdict === "达成" ? "good" : ""}">${verdict}</span>`,
				];
			}),
		) +
		`<p class="hint">从 RCL1 起计 · ${start != null && d.tick >= start ? num(d.tick - start) + " tick" : "没有有效的起点记录"}</p>`
	);
}
function taskAmount(t) {
	if (!Number.isFinite(t.amount)) return "—";
	const unit =
		t.kind === "fill_spawn" ||
		t.resourceType === "energy" ||
		(t.kind === "carry" && !t.resourceType)
			? "能量"
			: t.resourceType;
	return `${num(t.amount)} ${esc(unit)}`;
}

export function taskTable(d, l, s, match) {
	const active = d.tasks.filter((t) => t.active);
	const fills = active.filter((t) => t.kind === "fill_spawn");
	const spawning = l.structures.filter((o) => o.mine && o.type === "spawn" && o.spawning);
	const jobEnergy = fills.reduce((sum, t) => sum + t.amount, 0);
	const pool = l.structures.filter(
		(o) => o.mine && !o.off && ["spawn", "extension"].includes(o.type),
	);
	const missing = pool.reduce(
		(sum, o) => sum + Math.max(0, o.capacity - (o.store?.energy ?? 0)),
		0,
	);
	const list = s.history ? d.tasks.filter((t) => !t.active) : active;
	const chips = [
		["活跃", active.length],
		["历史", d.tasks.length - active.length],
	];
	const filters = chips
		.map(
			([label, count], i) =>
				`<button class="filter-chip ${Boolean(s.history) === !!i ? "active" : ""}" data-history="${i}" aria-pressed="${Boolean(s.history) === !!i}">${label} ${num(count)}</button>`,
		)
		.join("");
	return (
		`<div class="tools task-summary">${filters}<span>送能 ${num(fills.length)} 单 · 单内 ${num(jobEnergy)} 能量</span><span>全池缺 ${num(missing)} 能量</span><span>本房孵化中 ${num(spawning.length)} 只</span><a class="link" href="#/industry">全局待孵 ${num(d.globalQueued)} 单 ↗</a></div>` +
		table(
			[
				"任务",
				"优先级",
				"状态",
				"执行单位",
				"目标",
				"交付点",
				"资源量",
				"租约剩余（tick）",
				"原因",
			],
			list
				.filter((t) =>
					match(
						t.assignedTo,
						kind(t),
						t.kind,
						t.status,
						status[t.status],
						t.targetId,
						t.destId,
						t.id,
						taskAmount(t),
					),
				)
				.sort((a, b) => (s.history ? b.updatedAt - a.updatedAt : a.priority - b.priority))
				.map((t) => [
					esc(kind(t)),
					num(t.priority),
					esc(status[t.status] ?? t.status),
					l.byName.has(t.assignedTo) ? quick(l.byName.get(t.assignedTo)) : esc(t.assignedTo ?? "—"),
					target(d, l, t),
					target(d, l, t, "dest"),
					taskAmount(t),
					t.active && t.leaseUntil ? num(Math.max(0, t.leaseUntil - d.tick)) : "—",
					esc(t.status === "completed" ? "—" : (t.failureReason ?? "—")),
				]),
			"没有匹配的任务",
		)
	);
}

function contents(d, l, s, r) {
	const match = (...v) => v.join(" ").toLowerCase().includes(s.query.trim().toLowerCase());
	const units = l.units.filter((o) => match(o.name, o.unitCode, kind(l.tasks.get(o.name)), pos(o)));
	const structureRows = (list) =>
		list.map((o) => [
			quick(o),
			pos(o),
			o.hitsMax ? pair(o.hits, o.hitsMax) : "—",
			esc(energy(o)),
			esc(
				o.spawning?.name ?? (o.off ? "停用" : o.cooldown != null ? "冷却 " + num(o.cooldown) : "—"),
			),
		]);
	if (s.tab === "units")
		return table(
			["名称 · 点击跟踪", "坐标", "角色", "携能 / 容量", "寿命", "动作", "任务 · 来源 → 目的地"],
			units.map((o) => [
				quick(o),
				pos(o),
				esc(o.mine ? (o.unitCode ?? "己方") : (o.owner ?? "非己方")),
				esc(energy(o)),
				ttl(o, d.tick),
				esc(o.actions?.map((a) => a.kind).join(" · ") || "—"),
				taskLine(d, l, o.mine && l.tasks.get(o.name)),
			]),
			"没有匹配的单位",
		);
	if (s.tab === "tasks") return taskTable(d, l, s, match);
	if (s.tab === "structures")
		return table(
			["建筑", "坐标", "耐久", "能量 / 容量", "状态"],
			structureRows(
				l.structures
					.filter((o) => match(o.type, nameOf(o), label(o.type), o.id, pos(o)))
					.sort((a, b) => Number(a.type === "road") - Number(b.type === "road")),
			),
		);
	if (s.tab === "sites")
		return table(
			["建造目标", "坐标", "进度", "完成率"],
			l.sites
				.filter((o) => match(label(o.structureType), o.structureType, pos(o)))
				.map((o) => [
					quick(o),
					pos(o),
					pair(o.progress, o.progressTotal),
					pct(o.progress, o.progressTotal),
				]),
			"当前没有工地",
		);
	if (s.tab === "race") return race(d);
	if (s.tab === "layout")
		return (
			facts([
				["落地锚点", point(d.anchor)],
				["中心", pos(d.center)],
				["更新时间", num(d.planTick)],
				["建造阶段", num(d.buildLevel)],
				["主干复用", pair(r.trunkBuilt, r.trunk)],
				["规划外道路", num(r.offRoad)],
			]) +
			table(
				["类型", "已建", "工地", "蓝图位", "未建位置 · 点击定位"],
				Object.entries(d.plans)
					.filter(([k]) => match(k, label(k)))
					.map(([k, points]) => {
						const built = new Set(l.structures.filter((o) => o.type === k).map(tile));
						return [
							esc(label(k)),
							num(built.size),
							num(l.sites.filter((o) => o.structureType === k).length),
							num(points.length),
							`<div class="slots">${
								points
									.filter((p) => !built.has(p))
									.map((p) => quick(decode(p), point(p)))
									.join(" ") || "—"
							}</div>`,
						];
					}),
			)
		);
	const h = r.hunger;
	return (
		facts([
			["产出 EMA", num(r.produced, 2) + "/t"],
			["交付 EMA", num(r.delivered, 2) + "/t"],
			["消耗 EMA", num(r.consumed, 2) + "/t"],
			["升级取能落空积分", num(d.starved?.amount)],
			["积分记录 tick", num(d.starved?.tick)],
			[
				"供能缺口",
				h?.kind
					? `${h.kind === "cc" ? "控制器" : "孵化池"} ${num(h.deficit)} · ${num(d.tick - h.sinceTick)} t`
					: "—",
			],
		]) +
		table(
			["来源", "存量", "工位", "采集占比", "移动占比", "等待占比"],
			l.all
				.filter((o) => o.type === "source")
				.map((o) => {
					const w = d.worksites[o.id],
						split = d.split[o.id];
					return [
						quick(o, pos(o)),
						energy(o),
						w ? quick(w, pos(w)) : "—",
						...[split?.atSource, split?.transit, split?.waiting].map((a) =>
							a != null ? pct(a, 1) : "—",
						),
					];
				}),
		) +
		table(
			["库存点", "坐标", "耐久", "能量 / 容量", "状态"],
			structureRows(
				l.all.filter((o) =>
					[
						"storage",
						"terminal",
						"container",
						"ruin",
						"energy",
						"tombstone",
						"link",
						"tower",
						"spawn",
					].includes(o.type),
				),
			),
		) +
		table(
			["预留方", "资源", "数量", "交付点", "到期 tick"],
			d.reservations.map((o) => [
				esc(o.owner),
				esc(o.resourceType),
				num(o.amount),
				target(d, l, o, "dest"),
				num(o.expiresAt),
			]),
			"没有在途预留",
		)
	);
}

function summary(d, l, r) {
	const cc = l.controller,
		pool = l.structures.filter((o) => o.mine && !o.off && ["extension", "spawn"].includes(o.type));
	const grade = cc?.level ? `RCL ${cc.level}` : cc ? "中立" : "无控制器";
	const title = `<div class="world-heading"><h1>${esc(d.name)}</h1><span class="world-state ${d.stream ? "stream" : ""}">${d.stale ? "已过期" : d.stream ? "实时流" : d.loading ? "读取中" : "采样快照"}</span></div>`;
	const meter = cc?.level
		? `<div class="world-meter"><div>${quick(cc, grade)}<span>${cc.level === 8 ? "MAX" : pair(cc.progress ?? 0, cc.progressTotal)}</span></div>${bar(cc.level === 8 ? 1 : (cc.progress ?? 0), cc.level === 8 ? 1 : cc.progressTotal)}</div>`
		: "";
	const stats = [
		["归属", d.owner ?? (cc?.mine ? "己方" : d.reservedBy ? `预订 · ${d.reservedBy}` : grade)],
		["运行模式", r?.mode ?? "只读观察"],
	];
	if (r) {
		stats.push(
			[
				"孵化池",
				pair(
					pool.reduce((v, o) => v + (o.store?.energy ?? 0), 0),
					pool.reduce((v, o) => v + (o.capacity ?? 0), 0),
				),
			],
			[
				"单位 / 活跃任务",
				pair(l.units.filter((o) => o.mine).length, d.tasks.filter((t) => t.active).length),
			],
			[
				"扩展 / 工地",
				pair(l.structures.filter((o) => o.type === "extension" && o.mine).length, l.sites.length),
			],
			["非己方单位", num(l.units.filter((o) => !o.mine).length)],
		);
	} else {
		stats.push(
			["单位 / 工地", pair(l.units.length, l.sites.length)],
			["能量源", num(l.all.filter((o) => o.type === "source").length)],
		);
	}
	const sign = cc?.sign
		? `<blockquote>${esc(cc.sign)}${d.signAuthor ? `<cite>— ${esc(d.signAuthor)}</cite>` : ""}</blockquote>`
		: "";
	const sample =
		d.sampledAt && !d.stream
			? new Date(d.sampledAt).toLocaleTimeString("zh-CN", { hour12: false })
			: (d.tick ?? "—");
	return `${title}${meter}${facts(stats)}${sign}<div class="world-ticks">地图 ${esc(sample)}${r ? ` · 任务 ${esc(d.lastSeen ?? d.memoryTick ?? d.tick)}` : ""}</div>`;
}

function operationInfo(d, l, r) {
	const cc = l.controller;
	if (!r || !cc) return "";
	const h = r.hunger,
		spawns = l.structures.filter((o) => o.type === "spawn" && o.mine);
	const buffer = l.structures.filter(
		(o) => o.type === "container" && range(o, cc) <= settings.controllerRange,
	);
	const mismatch = spawns.length === 1 && d.anchor != null && tile(spawns[0]) !== d.anchor;
	return `${facts([
		["降级剩余", num(cc.downgradeTime - d.tick) + " t"],
		[
			"安全模式",
			cc.safeMode > d.tick
				? num(cc.safeMode - d.tick) + " t"
				: "可用 " + num(cc.safeModeAvailable) + " 次",
		],
		["布局 / 自动建造", `${r.layout ?? "—"} · ${on(r.autobuild)}`],
		["规划锚点", point(d.anchor)],
		[
			"控制器缓冲",
			buffer.length ? num(buffer.reduce((a, b) => a + (b.store?.energy ?? 0), 0)) : "未建",
		],
		["主干 / 规划外道路", pair(r.trunk, r.offRoad)],
	])}${spawns.map((o) => `<div class="tools">${quick(o, "Spawn " + pos(o))}<span>${esc(o.spawning?.name ?? "空闲")}</span></div>`).join("")}
	${mismatch ? '<p class="bad">Spawn 与蓝图锚点不一致</p>' : ""}${h?.kind ? `<p class="hint warn">${h.kind === "cc" ? "控制器" : "孵化池"}供能缺口 ${num(h.deficit)} · 持续 ${num(d.tick - h.sinceTick)} t</p>` : ""}`;
}

const publicTabs = ["units", "structures", "sites"];
export function mountDetail(el, name, getRooms, interval, onFocus) {
	const s = { name, p: null, tab: "units", query: "", follow: null };
	let d, l;
	const savedKey = "nexus-room:" + name;
	try {
		const saved = JSON.parse(sessionStorage.getItem(savedKey));
		if (saved) {
			s.p = saved.p;
			s.follow = saved.follow;
			if (Object.hasOwn(tabs, saved.tab)) s.tab = saved.tab;
		}
	} catch {}
	const find = (q) => $(q, el);
	el.innerHTML = `<div id="detail-body"><div class="detail-split"><div class="map-viewport"></div>
	<aside class="world-side"><section id="room-kpis"></section>
	<section class="world-inspect"><div class="panel-heading"><h2>格子检查</h2><span id="tracking"></span></div><div id="inspect"></div></section>
	<section id="room-run"><div class="panel-heading"><h2>房间运行</h2><button class="link" data-tab="race">冲级分段 →</button></div><div id="room-side"></div><div id="room-commands"></div></section>
	<div class="world-guide">拖动平移 · 滚轮缩放 · 双击放大</div></aside></div>
	<div class="detail-ledger"><div class="tools detail-tabs"><a href="#/rooms" class="link">← 房间管理</a>${Object.entries(
		tabs,
	)
		.map(([k, v]) => `<button class="filter-chip" data-tab="${k}">${v}</button>`)
		.join(
			"",
		)}<input id="detail-search" type="search" placeholder="名称、坐标或任务…" aria-label="筛选房间数据"><button class="link" id="return-map">地图 ↑</button></div><div id="detail-rows"></div></div></div>`;
	const viewport = find(".map-viewport"),
		search = find("#detail-search"),
		buttons = $$(".detail-tabs [data-tab]", el);
	function room() {
		return d?.owned ? getRooms().find((r) => r.name === s.name) : null;
	}
	function rows() {
		const r = room();
		if (!r && !publicTabs.includes(s.tab)) s.tab = "units";
		for (const b of buttons) {
			b.hidden = !r && !publicTabs.includes(b.dataset.tab);
			b.classList.toggle("active", b.dataset.tab === s.tab);
		}
		search.hidden = ["logistics", "race"].includes(s.tab);
		update(find("#detail-rows"), d ? contents(d, l, s, r) : empty("等待房间数据"));
	}
	function inspect(data) {
		d = data?.objects && (data.stream || data.sampledAt || data.owned) ? data : null;
		const r = room();
		find("#room-run").hidden = !r;
		if (!r) {
			find("#room-side").replaceChildren();
			find("#room-commands").replaceChildren();
		}
		if (!d) {
			find("#room-kpis").innerHTML =
				`<div class="world-heading"><h1>${esc(s.name)}</h1></div>${empty(data?.unavailable ? "该房间未开放" : data?.stale ? "暂无房间资料" : "正在读取房间…")}`;
			find("#tracking").textContent = "";
			find("#inspect").textContent = s.p != null ? point(s.p) + " " + terrainAt(data, s.p) : "";
			find("#detail-rows").textContent = "";
			for (const b of buttons) b.hidden = true;
			return;
		}
		l = lookup(d);
		find("#tracking").textContent = s.follow ? "跟踪中" : s.lost ? "单位已离开视野" : "";
		find("#room-kpis").innerHTML = summary(d, l, r);
		find("#inspect").innerHTML = inspection(d, l, s);
		if (r) {
			find("#room-side").innerHTML = operationInfo(d, l, r);
			find("#room-commands").innerHTML = actions(
				[
					["room.mode", "运行模式"],
					["layout.auto", "自动建造"],
					["spawn.unit", "孵化单位"],
				],
				s.name,
			);
		}
		rows();
		try {
			sessionStorage.setItem(
				"nexus-room:" + s.name,
				JSON.stringify({ p: s.p, follow: s.follow, tab: s.tab }),
			);
		} catch {}
	}
	inspect();
	const map = mountWorld(viewport, s, getRooms, interval, inspect, (next) => {
		s.query = search.value = "";
		s.tab = "units";
		s.history = false;
		find(".world-side").scrollTop = 0;
		onFocus(next);
	});
	const listeners = new AbortController();
	search.addEventListener("input", () => {
		s.query = search.value;
		rows();
	});
	el.addEventListener(
		"click",
		(e) => {
			const b = e.target.closest("button");
			if (!b) return;
			if (b.id === "return-map") {
				el.scrollIntoView({ block: "start" });
				return;
			}
			if (!d) return;
			const { track, tile: p, unit, tab, destination } = b.dataset;
			if (track) {
				s.lost = false;
				s.follow = s.follow === track ? null : track;
				inspect(d);
				map.draw();
			}
			if (p != null) {
				const fromRows = b.closest("#detail-rows");
				map.select(destination ?? s.name, Number(p), unit ?? null);
				if (fromRows) el.scrollIntoView({ block: "start" });
			}
			if (b.dataset.history !== undefined) {
				s.history = b.dataset.history === "1";
				rows();
				return;
			}
			if (tab) {
				s.history = false;
				s.tab = tab;
				s.query = search.value = "";
				rows();
				find(".detail-ledger").scrollIntoView({ block: "start" });
			}
		},
		{ signal: listeners.signal },
	);
	return {
		refresh: map.refresh,
		close() {
			listeners.abort();
			map.close();
			el.innerHTML = "";
		},
	};
}
