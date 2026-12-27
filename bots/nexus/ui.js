export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = (value) =>
	String(value ?? "").replace(
		/[&<>"']/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
	);
export const num = (n, d = 0) =>
	Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: d }) : "—";
export const pct = (a, b) => (b ? num((100 * a) / b, 1) + "%" : "—");
export const time = (t) => (t ? new Date(t).toLocaleTimeString("zh-CN", { hour12: false }) : "—");
export const pos = (p) => (p?.x != null && p.y != null ? `(${num(p.x)}, ${num(p.y)})` : "—");
export const pair = (a, b) => `${num(a)} / ${num(b)}`;
export const on = (v) => (v == null ? "—" : v ? "开启" : "关闭");
export const types = {
	source: "能量源",
	mineral: "矿物",
	energy: "掉落物",
	spawn: "孵化器",
	controller: "控制器",
	creep: "单位",
	powerCreep: "超能单位",
	tower: "防御塔",
	extension: "扩展",
	link: "链路",
	container: "容器",
	terminal: "终端",
	storage: "仓库",
	road: "道路",
	rampart: "护墙",
	constructedWall: "城墙",
	constructionSite: "工地",
	ruin: "废墟",
	tombstone: "墓碑",
	factory: "工厂",
	lab: "实验室",
	powerSpawn: "Power 处理器",
	observer: "观察者",
	extractor: "采矿器",
	nuker: "Nuker",
	flag: "旗帜",
};
export const label = (k) => (Object.hasOwn(types, k) ? types[k] : k);
export const stock = (v) =>
	Object.entries(v ?? {})
		.map(([k, n]) => `${k} ${num(n, 2)}`)
		.join(" · ") || "—";
export function panel(title, body, extra = "") {
	return `<article class="panel box"><div class="panel-heading"><h2>${esc(title)}</h2>${extra}</div>${body}</article>`;
}
export function facts(items) {
	return `<dl class="facts">${items.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v ?? "—")}</dd></div>`).join("")}</dl>`;
}
export const empty = (text) => `<div class="no-data">${esc(text)}</div>`;
export function table(headers, rows, msg = "暂无记录") {
	if (!rows.length) return empty(msg);
	return `<div class="grid-scroll"><table class="grid-table"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((cells) => `<tr>${cells.map((v) => `<td>${v ?? "—"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
export function update(el, html) {
	const nodes = $$(".grid-scroll", el);
	const scroll = nodes.map((n) => [n.scrollLeft, n.scrollTop]);
	el.innerHTML = html;
	$$(".grid-scroll", el).forEach((n, i) => {
		if (scroll[i]) n.scrollTo(...scroll[i]);
	});
}
export const roomLink = (name) =>
	`<a class="link" href="#/rooms/${encodeURIComponent(name)}">${esc(name)} ↗</a>`;
export const command = (id, text, values = {}) =>
	`<button class="secondary-button" data-command="${esc(id)}" data-fields="${esc(JSON.stringify(values))}">${esc(text)}</button>`;
export const bar = (a, b) =>
	`<div class="progress-track"><span style="background:var(--cyan);width:${Math.min(100, Math.max(0, b ? (a / b) * 100 : 0))}%"></span></div>`;
export const actions = (ids, room) =>
	`<div class="tools">${ids.map(([id, text]) => command(id, text, room ? { room, home: room } : {})).join("")}</div>`;
export const post = (path, data = {}) =>
	requestJson("/api/" + path, { method: "POST", body: JSON.stringify(data) });
let browserClient;
export async function requestJson(path, options = {}) {
 browserClient ??= import("./browserClient.js").then(({ createBrowserClient }) => createBrowserClient(window));
 return (await browserClient).request(path, options);
}
