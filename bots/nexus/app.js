import { $, $$, esc as escapeHtml, requestJson, actions, update, empty } from "./ui.js";
import { coordinates } from "./camera.js";
import { mountDetail } from "./detail.js";
import { controls, catalog, consoleView, settingsView } from "./control.js";
import {
	logistics,
	industry,
	market,
	remote as remotePage,
	combat,
	flag,
	diagnostics,
} from "./views.js";
const state = {
	config: null,
	data: null,
	filter: "all",
	search: "",
	refreshTimer: null,
	busy: false,
};

const colors = {
	cyan: "#78a5ff",
	green: "#9dc9b2",
	amber: "#ddb66d",
	red: "#d87979",
	violet: "#a99ad4",
	blue: "#9cc6df",
};
const roleColors = [
	colors.cyan,
	colors.green,
	colors.amber,
	colors.violet,
	colors.blue,
	colors.red,
	"#8da99b",
	"#c29a76",
];

function number(value, digits = 0) {
	const n = Number(value);
	if (!Number.isFinite(n)) return "—";
	return new Intl.NumberFormat("en-US", {
		maximumFractionDigits: digits,
		minimumFractionDigits: digits,
	}).format(n);
}

function compact(value) {
	const n = Number(value);
	if (!Number.isFinite(n)) return "—";
	const units = [
		[1e12, "T"],
		[1e9, "B"],
		[1e6, "M"],
		[1e3, "K"],
	];
	for (const [size, suffix] of units)
		if (Math.abs(n) >= size)
			return `${(n / size).toFixed(Math.abs(n) >= size * 100 ? 0 : 1).replace(/\.0$/, "")}${suffix}`;
	return number(n);
}

function percent(value, digits = 0) {
	const n = Number(value);
	return Number.isFinite(n) && n >= 0 ? `${number(Math.min(100, n), digits)}%` : "—";
}

function signed(value, suffix = "") {
	const n = Number(value);
	if (!Number.isFinite(n)) return "—";
	return `${n >= 0 ? "+" : ""}${compact(n)}${suffix}`;
}

function roomTag(mode) {
	const safe = ["main", "low", "high", "rush", "mini", "stop"].includes(mode) ? mode : "main";
	return `<span class="mode-tag ${safe}">${escapeHtml(safe)}</span>`;
}

function statusTag(status) {
	const safe = String(status ?? "unknown").toLowerCase();
	return `<span class="state-tag ${escapeHtml(safe)}">${escapeHtml(safe)}</span>`;
}

function postureLabel(posture) {
	return (
		{ develop: "DEVELOP", survive: "SURVIVE", expand: "EXPAND", war: "WAR" }[posture] ??
		String(posture ?? "UNKNOWN").toUpperCase()
	);
}

function setConnection(config, data) {
	const dot = $("#connection-dot");
	dot.classList.toggle("demo", Boolean(config.demo));
	dot.classList.toggle("offline", !config.demo && !config.connected);
	$("#connection-name").textContent = config.demo
		? "演示数据"
		: config.connected
			? config.server
			: "等待连接";
	$("#connection-sub").textContent = config.demo
		? "DEMO ENVIRONMENT"
		: config.connected
			? `${config.account} · ${config.shard}`
			: "在设置中添加游戏账号";
	$("#shard-name").textContent = `${data?.shard ?? config.shard ?? "—"}`;
}

function render(snapshot) {
	state.data = snapshot;
	const rooms = Array.isArray(snapshot.rooms) ? snapshot.rooms : [];
	const history = Array.isArray(snapshot.history) ? snapshot.history : [];
	const tasks = snapshot.tasks ?? {};
	const economy = snapshot.economy ?? {};
	const cpu = snapshot.cpu ?? {};
	const gcl = snapshot.gcl ?? {};

	const units = snapshot.units ?? {};

	$("#game-tick").textContent = number(snapshot.tick);
	$("#updated-at").textContent = snapshot.generatedAt
		? `更新于 ${new Date(snapshot.generatedAt).toLocaleTimeString("zh-CN", { hour12: false })}`
		: "等待快照";
	$("#footer-sync").textContent = `SNAPSHOT · ${number(snapshot.tick)} · ${rooms.length} ROOMS`;
	$("#room-nav-count").textContent = String(rooms.length).padStart(2, "0");
	$("#posture-pill").dataset.posture = snapshot.posture ?? "develop";
	$("#posture-pill span").textContent = postureLabel(snapshot.posture);

	const energyPct = cpu.bucket > 0 ? Math.min(100, (cpu.bucket / 10000) * 100) : 0;
	const spawnEnergy = rooms.reduce((sum, room) => sum + (room.spawnEnergy ?? 0), 0);
	const capacity = rooms.reduce((sum, room) => sum + (room.energyCapacity ?? 0), 0);
	const metrics = [
		{
			label: "GLOBAL CONTROL LEVEL",
			value: `GCL ${number(gcl.level)}`,
			unit: percent(gcl.percent, 1),
			foot:
				gcl.etaTicks > 0
					? `预计升级 · ${compact(gcl.etaTicks)} ticks`
					: `${number(gcl.progress)} / ${number(gcl.progressTotal)}`,
			accent: colors.cyan,
			bar: gcl.percent,
		},
		{
			label: "ENERGY RESERVE",
			value: compact(economy.energy),
			unit: "ENERGY",
			foot: `${signed(economy.energyDelta)} 本周期`,
			footClass: Number(economy.energyDelta) >= 0 ? "positive" : "warning",
			accent: colors.green,
			bar: Math.min(100, Number(economy.energy) / 25000),
		},
		{
			label: "ACTIVE WORKFORCE",
			value: number(units.total),
			unit: "CREEPS",
			foot: `${number(units.remote)} 外矿单位 · ${number(rooms.length)} 个己方房`,
			accent: colors.amber,
			bar: Math.min(100, Number(units.total) * 2),
		},
		cpu.bucket == null && capacity
			? {
					label: "SPAWN ENERGY",
					value: number(spawnEnergy),
					unit: `/ ${number(capacity)}`,
					foot: `${number(rooms.reduce((sum, room) => sum + room.spawning, 0))} 孵化中 · ${number(rooms.reduce((sum, room) => sum + room.constructionSites, 0))} 个工地`,
					accent: colors.violet,
					bar: (spawnEnergy / capacity) * 100,
				}
			: {
					label: "CPU BUCKET",
					value: number(cpu.bucket),
					unit: "/ 10,000",
					foot: `当前 ${number(cpu.used, 2)} · 均值 ${number(cpu.average, 2)}`,
					accent: colors.violet,
					bar: energyPct,
				},
	];
	$("#metric-grid").innerHTML = metrics
		.map(
			(item) =>
				`<article class="metric-card" style="--metric-accent:${item.accent}"><div class="metric-label">${item.label}</div><div class="metric-value-line"><strong class="metric-value">${escapeHtml(item.value)}</strong><span class="metric-unit">${escapeHtml(item.unit)}</span></div><div class="metric-foot ${item.footClass ?? ""}">${escapeHtml(item.foot)}</div><div class="metric-mini-bar"><span style="width:${Math.max(0, Math.min(100, Number(item.bar) || 0))}%"></span></div></article>`,
		)
		.join("");

	$("#energy-total").textContent = compact(economy.energy);
	$(".energy-chart-panel .chart-axis span").textContent = `${history.length} 个采样点`;
	const change = $("#energy-change");
	change.textContent = `${signed(economy.energyDelta)} / window`;
	change.classList.toggle("negative", Number(economy.energyDelta) < 0);
	$("#unit-total-label").textContent = `${number(units.total)} UNITS`;
	$("#role-total").textContent = number(units.total);
	$("#role-legend").innerHTML = renderRoleLegend(units.byRole);

	$("#overview-rooms").innerHTML = rooms.length
		? rooms.slice(0, 3).map(renderRoomCard).join("")
		: '<div class="empty-inline">尚无己方房间数据。</div>';
	$("#task-bars").innerHTML = renderTaskBars(tasks);
	$("#remote-summary").innerHTML = renderRemoteSummary(snapshot.remotes);
	$("#economy-metrics").innerHTML = [
		{
			label: "ENERGY NET FLOW",
			value: signed(economy.energyDelta),
			unit: "PER WINDOW",
			color: Number(economy.energyDelta) >= 0 ? colors.green : colors.red,
			foot: "最近统计周期净变化",
		},
		{
			label: "CARRY UTILIZATION",
			value:
				Number(economy.carryUtilization) >= 0
					? percent(Number(economy.carryUtilization) * 100)
					: "—",
			unit: "UTILIZATION",
			color: colors.cyan,
			foot: "搬运单位忙碌占比",
		},
		{
			label: "HARVEST EFFICIENCY",
			value:
				Number(economy.harvestEfficiency) >= 0
					? number(Number(economy.harvestEfficiency) * 100, 1) + "%"
					: "—",
			unit: "OF CAPACITY",
			color: colors.green,
			foot: "实际产出 / 理论产能",
		},
		{
			label: "BOTTLENECK",
			value: escapeHtml(economy.bottleneck ?? "—").toUpperCase(),
			unit: "DIAGNOSIS",
			color: economy.bottleneck && economy.bottleneck !== "none" ? colors.amber : colors.green,
			foot: `${number(economy.reserved)} reserved · ${number(economy.overdueReclaimed)} 回收`,
		},
	]
		.map(
			(item) =>
				`<article class="metric-card" style="--metric-accent:${item.color}"><div class="metric-label">${item.label}</div><div class="metric-value-line"><strong class="metric-value">${item.value}</strong><span class="metric-unit">${item.unit}</span></div><div class="metric-foot">${escapeHtml(item.foot)}</div></article>`,
		)
		.join("");
	$("#reserve-list").innerHTML = rooms.length
		? rooms
				.map(
					(room) =>
						`<div class="reserve-item"><div class="reserve-top"><span>${escapeHtml(room.name)} · RCL${number(room.rcl)}</span><strong>${compact(room.energy)}</strong></div><div class="progress-track"><span style="width:${Math.max(2, Math.min(100, (Number(room.energy) / Math.max(1, Number(economy.energy))) * 100))}%;background:${room.mode === "stop" ? "#858b8c" : colors.green}"></span></div></div>`,
				)
				.join("")
		: '<div class="empty-inline">等待房间快照</div>';

	renderRoomTable();
	renderRoomProgress();
	renderEnergyChart($("#energy-chart"), history);
	renderEnergyChart($("#energy-chart-large"), history);
	renderRoleChart(units.byRole);
	setConnection(state.config, snapshot);
}

function renderRoleLegend(roles = {}) {
	const entries = Object.entries(roles)
		.filter(([, count]) => Number(count) > 0)
		.sort((a, b) => Number(b[1]) - Number(a[1]));
	return (
		entries
			.map(
				([role, count], index) =>
					`<span class="legend-item"><i style="--legend-color:${roleColors[index % roleColors.length]}"></i>${escapeHtml(role)} ${number(count)}</span>`,
			)
			.join("") || '<span class="empty-inline">暂无单位数据</span>'
	);
}

function renderRoomCard(room) {
	const paused = room.mode === "stop";
	const pct = Number(room.progressPercent) || 0;
	const progress =
		room.progressTotal > 0
			? `${number(room.progress)} / ${number(room.progressTotal)} · ${percent(pct, 1)}`
			: percent(pct, 1);
	const buildings =
		room.roads === undefined
			? ""
			: `<div class="room-card-foot"><span>${number(room.extensions)} 扩展</span><span>${number(room.roads)} 道路</span><span>${number(room.constructionSites)} 工地</span></div>`;
	return `<a class="room-card" href="#/rooms/${encodeURIComponent(room.name)}"><div class="room-card-top"><span class="room-name"><i class="room-level-dot ${paused ? "paused" : ""}"></i>${escapeHtml(room.name)}</span>${roomTag(room.mode)}</div><div class="room-card-progress"><div class="room-progress-head"><span>RCL ${number(room.rcl)}${Number(room.rcl) < 8 ? ` → ${number(Number(room.rcl) + 1)}` : " · MAX"}</span><span>${Number(room.rcl) < 8 ? progress : "MAX"}</span></div><div class="progress-track"><span style="width:${Number(room.rcl) >= 8 ? 100 : Math.max(0, Math.min(100, pct))}%;background:${paused ? "#747b7b" : colors.cyan}"></span></div></div><div class="room-card-foot"><span>${compact(room.energy)} ENERGY</span><span>${number(room.creeps)} CREEPS</span><span>${number(room.tasks)} TASKS</span></div>${buildings}</a>`;
}

function renderTaskBars(tasks) {
	const available = Number(tasks.available) || 0;
	const running = (Number(tasks.leased) || 0) + (Number(tasks.inProgress) || 0);
	const total = available + running;
	const rows = [
		["可领取", available, colors.cyan],
		["执行中", running, colors.green],
		["历史 · 完成", Number(tasks.completed) || 0, colors.violet],
		[
			"历史 · 失败 / 取消",
			(Number(tasks.failed) || 0) + (Number(tasks.cancelled) || 0),
			colors.amber,
		],
	];
	const max = Math.max(1, ...rows.map((row) => row[1]));
	return (
		`<div class="task-row"><span>活跃任务</span><div class="task-track"><span style="width:${total ? 100 : 0}%;--task-color:${colors.cyan}"></span></div><strong>${number(total)}</strong></div>` +
		rows
			.map(
				([label, count, color]) =>
					`<div class="task-row"><span>${label}</span><div class="task-track"><span style="width:${Math.max(count > 0 ? 5 : 0, (count / max) * 100)}%;--task-color:${color}"></span></div><strong>${number(count)}</strong></div>`,
			)
			.join("")
	);
}

function renderRemoteSummary(remotes = []) {
	if (!remotes.length) return '<div class="empty-inline">没有已登记的外矿目标</div>';
	return remotes
		.slice(0, 4)
		.map(
			(remote) =>
				`<div class="remote-summary-row"><span>${escapeHtml(remote.room)}</span>${statusTag(remote.state)}<small>${escapeHtml(remote.home)}</small></div>`,
		)
		.join("");
}

function filteredRooms() {
	const rooms = state.data?.rooms ?? [];
	return rooms.filter((room) => {
		const filterMatch =
			state.filter === "all" ||
			(state.filter === "stop" ? room.mode === "stop" : room.mode !== "stop");
		return filterMatch && room.name.toLowerCase().includes(state.search.toLowerCase());
	});
}

function renderRoomTable() {
	const first = state.data?.rooms?.[0]?.name;
	$("#open-world").hidden = !first || state.config.demo;
	if (first) $("#open-world").href = "#/rooms/" + encodeURIComponent(first);
	const rooms = filteredRooms();
	$("#room-count").textContent = `${rooms.length} ROOMS`;
	$("#room-empty").classList.toggle("hidden", rooms.length > 0);
	$("#room-table-body").innerHTML = rooms
		.map((room) => {
			const pct = Number(room.progressPercent) || 0;
			const downgrade = Number(room.ticksToDowngrade) || 0;
			return `<tr data-room="${escapeHtml(room.name)}"><td><span class="room-name"><i class="room-level-dot ${room.mode === "stop" ? "paused" : ""}"></i>${escapeHtml(room.name)}</span></td><td><span class="table-mode">${roomTag(room.mode)}</span></td><td><div class="table-progress"><div class="progress-track"><span style="width:${Number(room.rcl) >= 8 ? 100 : Math.max(0, Math.min(100, pct))}%;background:${colors.cyan}"></span></div><span>${Number(room.rcl) >= 8 ? "MAX" : `${number(room.rcl)} · ${percent(pct)}`}</span></div></td><td class="mono-value">${compact(room.energy)}</td><td class="mono-value">${number(room.creeps)}</td><td class="mono-value">${number(room.constructionSites)}</td><td class="mono-value ${downgrade > 0 && downgrade < 10000 ? "warning" : ""}">${downgrade > 0 ? compact(downgrade) : "—"}</td><td><a class="link" href="#/rooms/${encodeURIComponent(room.name)}">查看地图 →</a>
</td></tr>`;
		})
		.join("");
}

function renderRoomProgress() {
	const rooms = [...(state.data?.rooms ?? [])].sort((a, b) => Number(b.rcl) - Number(a.rcl));
	$("#room-progress-bars").innerHTML = rooms.length
		? rooms
				.map(
					(room, index) =>
						`<div class="room-progress-row"><span class="room-name">${escapeHtml(room.name)}</span><div class="progress-track"><span style="width:${Number(room.rcl) >= 8 ? 100 : Math.max(0, Math.min(100, Number(room.progressPercent) || 0))}%;--row-color:${roleColors[index % roleColors.length]}"></span></div><span class="room-progress-value">RCL ${number(room.rcl)}${Number(room.rcl) < 8 ? ` · ${percent(room.progressPercent)}` : ""}</span></div>`,
				)
				.join("")
		: '<div class="empty-inline">等待房间数据</div>';
}

function canvasContext(canvas) {
	if (!canvas) return null;
	const bounds = canvas.getBoundingClientRect();
	if (!bounds.width || !bounds.height) return null;
	const scale = window.devicePixelRatio || 1;
	canvas.width = Math.round(bounds.width * scale);
	canvas.height = Math.round(bounds.height * scale);
	const ctx = canvas.getContext("2d");
	ctx.scale(scale, scale);
	return { ctx, width: bounds.width, height: bounds.height };
}

function renderEnergyChart(canvas, history) {
	const surface = canvasContext(canvas);
	if (!surface) return;
	const { ctx, width, height } = surface;
	ctx.clearRect(0, 0, width, height);
	const values = history.map((item) => Number(item.energy)).filter(Number.isFinite);
	const padding = { top: 10, right: 7, bottom: 12, left: 36 };
	const chartW = width - padding.left - padding.right;
	const chartH = height - padding.top - padding.bottom;
	ctx.font = '9px "DM Mono", monospace';
	ctx.textBaseline = "middle";
	for (let i = 0; i <= 3; i += 1) {
		const y = padding.top + (chartH * i) / 3;
		ctx.strokeStyle = "#2b3031";
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(padding.left, y);
		ctx.lineTo(width - padding.right, y);
		ctx.stroke();
		const value = values.length ? Math.max(...values) * (1 - i / 3) : 0;
		ctx.fillStyle = "#626a6b";
		ctx.textAlign = "left";
		ctx.fillText(compact(value), 0, y);
	}
	if (values.length < 2 || chartW <= 0) {
		ctx.fillStyle = "#707877";
		ctx.textAlign = "center";
		ctx.fillText("趋势采样中", width / 2, height / 2);
		return;
	}
	const max = Math.max(1, ...values);
	const min = Math.min(0, ...values);
	const range = Math.max(1, max - min);
	const coords = values.map((value, index) => ({
		x: padding.left + (chartW * index) / (values.length - 1),
		y: padding.top + chartH - ((value - min) / range) * chartH,
	}));
	ctx.beginPath();
	coords.forEach((point, index) =>
		index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y),
	);
	ctx.strokeStyle = colors.cyan;
	ctx.lineWidth = 1.8;
	ctx.lineJoin = "round";
	ctx.lineCap = "round";
	ctx.stroke();
	const last = coords.at(-1);
	if (last) {
		ctx.beginPath();
		ctx.arc(last.x, last.y, 3, 0, Math.PI * 2);
		ctx.fillStyle = colors.cyan;
		ctx.fill();
	}
}

function renderRoleChart(roles = {}) {
	const canvas = $("#role-chart");
	const surface = canvasContext(canvas);
	if (!surface) return;
	const { ctx, width, height } = surface;
	ctx.clearRect(0, 0, width, height);
	const entries = Object.entries(roles)
		.filter(([, value]) => Number(value) > 0)
		.sort((a, b) => Number(b[1]) - Number(a[1]));
	const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
	const cx = width / 2,
		cy = height / 2,
		radius = Math.min(width, height) * 0.43,
		inner = radius * 0.73;
	ctx.beginPath();
	ctx.arc(cx, cy, radius, 0, Math.PI * 2);
	ctx.strokeStyle = "#303536";
	ctx.lineWidth = radius - inner;
	ctx.stroke();
	if (!total) return;
	let angle = -Math.PI / 2;
	entries.forEach(([, count], index) => {
		const next = angle + (Number(count) / total) * Math.PI * 2;
		ctx.beginPath();
		ctx.arc(cx, cy, (radius + inner) / 2, angle, next - 0.025);
		ctx.strokeStyle = roleColors[index % roleColors.length];
		ctx.lineWidth = radius - inner;
		ctx.lineCap = "butt";
		ctx.stroke();
		angle = next;
	});
}

function toast(message, kind = "") {
	const node = document.createElement("div");
	node.className = `toast ${kind}`;
	node.textContent = message;
	$("#toast-stack").append(node);
	setTimeout(() => node.remove(), 4300);
}

const pages = {
	overview: ["◫", "总览"],
	rooms: ["⌂", "房间管理"],
	economy: ["⇄", "资源与物流"],
	industry: ["◇", "生产与合成", "PRODUCTION", "设施、合成任务、强化预订与孵化等待。", industry],
	market: ["↗", "市场交易", "MARKET", "实时订单按价排序，价格未扣除运输能耗。"],
	remote: [
		"⌗",
		"外矿与道路",
		"REMOTE MINING",
		"自动能源外矿由 Nexus.remote 管理，采矿登记单独展示。",
		remotePage,
	],
	combat: ["⛉", "作战与扩张", "OPERATIONS", "威胁观测、编队和扩张计划。", combat],
	flag: ["⚑", "旗帜工作台", "FLAGS", "查看旗帜位置与颜色，或从房间地图选点。", flag],
	operations: ["⌘", "全部手操指令", "COMMANDS", "按用途查找指令，填写参数后预览或复制。"],
	console: ["›_", "实时控制台", "CONSOLE", "查看游戏日志、错误和指令回执。"],
	settings: ["⚙", "连接设置", "CONNECTION", "查看连接状态、服务器、分片和模块遥测。"],
};
const nav = $(".side-nav"),
	workspace = $("#workspace");
nav.innerHTML = Object.entries(pages)
	.map(
		([key, [icon, title]]) =>
			`<a class="nav-item" data-page="${key}" href="#/${key}" title="${title}"><span class="nav-icon">${icon}</span><span>${title}</span>${key === "rooms" ? '<span class="nav-tail" id="room-nav-count">—</span>' : ""}</a>`,
	)
	.join("");
$("#room-actions").innerHTML = actions([
	["room.mode", "运行模式"],
	["room.auto", "新房接管"],
	["layout.auto", "自动建造"],
	["layout.build", "重建布局"],
	["Nexus.modes", "策略查询"],
]);
let page,
	sub,
	view,
	signature = "";
function revealActiveItem() {
	nav.querySelector(".active")?.scrollIntoView({ block: "nearest" });
}
function setMenu(open) {
	document.body.classList.toggle("menu-open", open);
	$("#menu").setAttribute("aria-expanded", String(open));
	if (open) revealActiveItem();
}
function roomBreadcrumb(name) {
	const back = document.createElement("a");
	back.href = "#/rooms";
	back.textContent = pages.rooms[1];
	$("#breadcrumb-page").replaceChildren(back, " / " + name);
}
function route() {
	const [key, child] = location.hash.replace(/^#\/?/, "").split("/");
	page = Object.hasOwn(pages, key) ? key : "overview";
	sub = child || "";
	setMenu(false);
	const [, title, kicker, desc] = pages[page],
		detail = page === "rooms" && sub;
	const target = detail
		? "detail"
		: ["overview", "rooms", "economy"].includes(page)
			? page
			: "other";
	for (const item of $$(".nav-item")) {
		const active = item.dataset.page === page;
		item.classList.toggle("active", active);
		if (active) item.setAttribute("aria-current", "page");
		else item.removeAttribute("aria-current");
	}
	for (const section of $$(".page"))
		section.classList.toggle("active", section.id === "page-" + target);
	document.body.classList.toggle("world-page", Boolean(detail && coordinates(sub)));
	revealActiveItem();
	if (detail) roomBreadcrumb(sub);
	else $("#breadcrumb-page").textContent = title;
	document.title = `${detail || title} · Nexus`;
	if (target === "other") {
		$("#page-title").textContent = title;
		$("#kicker").textContent = kicker;
		$("#subtitle").textContent = desc;
		const more = $("#more-commands");
		more.textContent = page === "operations" ? "" : "相关指令 →";
		more.href = "#/operations/" + ({ settings: "system", console: "diag" }[page] ?? page);
	}
	signature = "";
	$(".page-wrap").scrollTo(0, 0);
	paintPage();
}
let connectionRevision=0;
function paintPage() {
	const c = state.config,
		d = state.data;
	if (!c) return;
	const permission = page === "console" || page === "settings" ? c.canControl : undefined;
	const key = JSON.stringify([
		page,
		page === "rooms" && sub ? "map" : sub,
		c.server,
		c.account,
		c.shard,
		permission,
		c.until, connectionRevision, c.connectionId,
		Boolean(d),
	]);
	if (key !== signature) {
		view?.close();
		view = null;
		signature = key;
		workspace.innerHTML = "";
		if (page === "rooms" && sub) {
			const el = $("#page-detail");
			el.innerHTML =
				'<a class="link" href="#/rooms">← 房间管理</a>' + empty(d ? "当前没有该房间" : "等待连接");
			if (d && coordinates(sub) && !c.demo)
				view = mountDetail(
					el,
					sub,
					() => state.data?.rooms ?? [],
					c.detailRefreshMs,
					(name) => {
						sub = name;
						history.replaceState(null, "", "#/rooms/" + name);
						roomBreadcrumb(name);
						document.title = name + " · Nexus";
					},
				);
		}
		if (page === "operations") catalog(workspace, sub);
		if (page === "console") view = consoleView(workspace, c);
		if (page === "settings") settingsView(workspace, c, async()=>{connectionRevision++; await refresh();}, toast);
		if (page === "market" && d) view = market(workspace, () => state.data, c.marketRefreshMs);
	}
	if (!d) return;
	if (page === "settings") update($("#diagnostics"), diagnostics(d, c));
	if (page === "economy") update($("#logistics"), logistics(d));
	if (pages[page][4]) update(workspace, pages[page][4](d));
	render(d);
}
async function refresh() {
	if (state.busy) { state.again=true;return; }
	state.busy = true;
	clearTimeout(state.refreshTimer);
	try {
		const { data, config, stale, message } = await requestJson("/api/dashboard");
		const changed =
			state.config && ["server", "account", "shard", "connectionId"].some((k) => state.config[k] !== config[k]);
		if ((changed || (state.config?.canControl && !config.canControl)) && $("#command-dialog").open)
			$("#command-dialog").close();
		document.body.classList.toggle("no-snapshot", !data);
		state.config = config;
		state.data = data;
  if (config.browser && !config.connected && !location.hash){
   history.replaceState(null,"","#/settings");
   route();
  }
		controller.sync();
		setConnection(config, data);
		$("#notice").textContent = message ?? (stale ? "采样中断，显示最近一次数据，正在重试。" : "");
		if (!data) {
			$("#game-tick").textContent = "—";
			$("#room-nav-count").textContent = "—";
			$("#footer-sync").textContent = "SNAPSHOT · —";
		}
		paintPage();
	} catch (err) {
		$("#notice").textContent = "刷新失败 · " + err.message + " · 自动重试中";
		$("#connection-dot").classList.add("offline");
	} finally {
		state.busy = false;
		state.refreshTimer = setTimeout(refresh, state.again?0:(state.config?.refreshMs ?? 5000));
  state.again=false;
	}
}
const controller = controls(state, refresh, toast);
$("#refresh-button").addEventListener("click", () => {
	void refresh();
	view?.refresh?.();
});
$("#room-search").addEventListener("input", (e) => {
	state.search = e.target.value;
	renderRoomTable();
});
$("#room-filters").addEventListener("click", (e) => {
	if (!e.target.dataset.filter) return;
	state.filter = e.target.dataset.filter;
	for (const b of $$("#room-filters button"))
		b.classList.toggle("active", state.filter === b.dataset.filter);
	renderRoomTable();
});
$("#menu").addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && document.body.classList.contains("menu-open")) setMenu(false);
});
document.addEventListener("click", (e) => {
	const row = e.target.closest("[data-room]"),
		go = e.target.closest("[data-go]");
	if (row && !e.target.closest("a")) location.hash = "/rooms/" + row.dataset.room;
	if (go) location.hash = "/" + go.dataset.go;
	if (
		document.body.classList.contains("menu-open") &&
		(!e.target.closest(".sidebar,#menu") || e.target.closest(".sidebar a"))
	)
		setMenu(false);
});
window.addEventListener("pageshow", (e) => {
	if (e.persisted) location.reload();
});
window.addEventListener("hashchange", route);
window.addEventListener("resize", () => {
	revealActiveItem();
	if (state.data) render(state.data);
});
route();
void refresh();
