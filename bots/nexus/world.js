import settings from "./config.json" with { type: "json" };
import { $, $$, esc, requestJson } from "./ui.js";
import { camera, coordinates, side, clamp, pack, decode, hit, position } from "./camera.js";
import { painter } from "./paint.js";

const config = settings.world;
const layers = {
	building: "建筑",
	road: "道路",
	site: "工地",
	unit: "单位",
	resource: "资源",
	flag: "旗帜",
	label: "房间名",
	visual: "RoomVisual",
	effect: "动作",
	grid: "网格",
	plan: "蓝图",
	trunk: "主干",
	heat: "拥堵",
};
const paths = {
	search: "M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
	home: "M3 10l9-8 9 8v11h-6v-7H9v7H3z",
	layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
	expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
	shrink: "M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6",
	locate:
		"M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0",
	plus: "M5 12h14M12 5v14",
	minus: "M5 12h14",
};
const icon = (k) =>
	`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
const tool = (id, label, attr = "") =>
	`<button type="button" data-world="${id}" title="${label}" aria-label="${label}" ${attr}>${icon(id)}</button>`;
const viewKey = "nexus:world:layers";
function toolbar(rooms, s) {
	return `<canvas id="room-map" aria-label="世界地图，拖拽平移，滚轮缩放，双击放大，方向键选择格子" tabindex="0"></canvas>
	<div class="map-north">
		<form class="map-glass world-search" role="search"><button title="定位房间" aria-label="定位房间">${icon("search")}</button><input name="room" aria-label="搜索房间" placeholder="搜索房间…" autocomplete="off" spellcheck="false" maxlength="10" list="my-rooms"><datalist id="my-rooms">${rooms.map((r) => `<option value="${esc(r.name)}"></option>`).join("")}</datalist>${tool("home", "返回己方房间")}</form>
		<div class="map-glass world-options"><select id="world-display" aria-label="房间标注"><option value="name">房间名称</option><option value="owner">房间归属</option><option value="level">控制器等级</option></select>${tool("layers", "地图图层", 'aria-expanded="false"')}${tool("expand", "专注地图", 'aria-pressed="false"')}</div>
	</div>
	<div class="map-glass layer-sheet" hidden><div class="panel-heading"><strong>地图图层</strong><button data-world="reset" class="link">恢复默认</button></div><div class="layers">${Object.entries(
		layers,
	)
		.map(
			([k, title]) =>
				`<label><input type="checkbox" data-layer="${k}" ${s.layers[k] ? "checked" : ""}>${title}</label>`,
		)
		.join("")}</div></div>
	<div class="world-dock"><div class="map-glass">${tool("locate", "定位选中房间或格子")}</div><div class="map-glass">${tool("plus", "放大", 'data-zoom="1"')}${tool("minus", "缩小", 'data-zoom="-1"')}</div>
	<div class="map-glass presets">${config.presets.map((n) => `<button data-preset="${n}" title="${Math.sqrt(n)} × ${Math.sqrt(n)} 房间" aria-label="${n} 房视图">${n}</button>`).join("")}</div></div>
	<div id="map-badge" class="map-glass"><span id="map-time"></span><button id="zoom-reset" title="恢复初始视野" data-world="default"></button></div>
	<div id="world-hover" hidden></div><div id="detail-error" role="status"></div>`;
}

export function terrainAt(d, p) {
	if (!d?.terrain) return "地形未取得";
	const { x, y } = decode(p),
		n = Number(d.terrain[y * side + x]);
	return n & 1 ? "墙体" : n & 2 ? "沼泽" : "平原";
}

export function mountWorld(view, s, getRooms, interval, inspect, onFocus) {
	const cam = camera(s.name),
		rooms = new Map();
	const defaults = () =>
		Object.fromEntries(Object.keys(layers).map((k) => [k, config.defaultLayers.includes(k)]));
	s.layers = defaults();
	s.display = "name";
	try {
		Object.assign(s.layers, JSON.parse(localStorage.getItem(viewKey)));
	} catch {}
	view.innerHTML = toolbar(getRooms(), s);
	const $v = (q) => $(q, view),
		canvas = $v("canvas"),
		paint = painter(canvas),
		error = $v("#detail-error");
	const sheet = $v(".layer-sheet"),
		form = $v("form"),
		pointers = new Map();
	const listeners = new AbortController(),
		{ signal } = listeners;
	const key = crypto.getRandomValues(new Uint32Array(2)).join("-");
	let limit = config.detailLimit,
		timer,
		raf,
		next = false,
		busy = false,
		dragging = false,
		lastTick,
		dragOrigin,
		missingSince,
		zoomPreset = config.detailLimit,
		messageTimer;
	function listen(el, type, handler, options = {}) {
		el.addEventListener(type, handler, { ...options, signal });
	}
	function draw() {
		if (raf || signal.aborted || document.hidden) return;
		raf = requestAnimationFrame((now) => {
			raf = undefined;
			if (paint(cam, rooms, s, now)) draw();
		});
	}
	function status() {
		const list = cam
			.visible()
			.map((v) => rooms.get(v.name))
			.filter(Boolean);
		const live = list.filter((d) => d.stream).length,
			sampled = list
				.filter((d) => d.sampledAt || d.owned)
				.filter((d) => !d.stream && !d.points).length;
		const points = list.filter((d) => d.points).length;
		const loaded = live + sampled + points;
		const legend = (color, label) => `<span style="--dot:${color}">${label}</span>`;
		const { style } = config;
		$v("#map-time").innerHTML =
			`${loaded} 房 ${legend(style.stream, live + " 实时")} ${legend(style.sample, sampled + " 快照")} ${points ? legend(style.summary, points + " 简图") : ""}`;
		$v("#zoom-reset").textContent =
			Math.round(((cam.c.scale * side) / Math.min(cam.c.width, cam.c.height)) * 100) + "%";
		for (const b of $$("[data-preset]", view))
			b.setAttribute("aria-pressed", String(Number(b.dataset.preset) === zoomPreset));
	}
	function move() {
		s.hover = null;
		$v("#world-hover").hidden = true;
		draw();
		status();
		clearTimeout(timer);
		timer = setTimeout(refresh, config.settleMs);
	}
	function fitPreset() {
		const span = Math.sqrt(zoomPreset);
		cam.fit(span === 1 ? config.detailSpan : span);
		cam.jump(s.name);
		if (span % 2 === 0) cam.pan((cam.c.scale * side) / 2, (cam.c.scale * side) / 2);
	}
	function resize() {
		if (!view.clientWidth || !view.clientHeight) return;
		cam.resize(view.clientWidth, view.clientHeight);
		if (zoomPreset) fitPreset();
		move();
	}
	const observer = new ResizeObserver(resize);
	observer.observe(view);
	function choose(name, p, follow = null, recenter = false) {
		if (!coordinates(name)) return;
		const changed = s.name !== name;
		missingSince = undefined;
		Object.assign(s, { name, p, follow, lost: false });
		if (changed) onFocus(name);
		inspect(rooms.get(name));
		draw();
		if (!recenter && (changed || !rooms.get(name)?.objects)) void refresh();
	}
	function select(name, p, follow = null) {
		if (!coordinates(name)) return;
		choose(name, p, follow, true);
		cam.jump(name, p);
		if (cam.c.scale * side < Math.min(cam.c.width, cam.c.height) / config.detailSpan)
			cam.fit(config.focusSpan);
		zoomPreset = null;
		limit = config.detailLimit;
		move();
	}
	function locate(name) {
		choose(name, null, null, true);
		if (zoomPreset) fitPreset();
		else cam.jump(name);
		move();
	}
	function zoom(factor, x, y) {
		zoomPreset = null;
		limit = config.detailLimit;
		cam.zoom(factor, x, y);
		move();
	}
	function cursor(x, y) {
		const hover = cam.at(x, y),
			{ name, p } = hover,
			loc = decode(p),
			d = rooms.get(name);
		const same = s.hover?.p === p && s.hover.name === name;
		s.hover = hover;
		const source = d?.unavailable
			? "未开放"
			: d?.stale
				? "已过期"
				: d?.stream
					? "实时"
					: d?.points
						? "简图"
						: d?.owned || d?.sampledAt
							? "快照"
							: "加载中";
		const text = `${name}  (${loc.x}, ${loc.y}) ${d?.terrain ? terrainAt(d, p) + " · " : ""}${source}`;
		const tip = $v("#world-hover");
		if (tip.textContent !== text) tip.textContent = text;
		tip.hidden = false;
		tip.style.left = clamp(x + 15, 0, view.clientWidth - tip.offsetWidth - 4) + "px";
		tip.style.top = (y < 50 ? y + 22 : y - 34) + "px";
		if (!same) draw();
	}
	function point(e) {
		const box = canvas.getBoundingClientRect();
		return { x: e.clientX - box.left, y: e.clientY - box.top };
	}
	function gesture() {
		const [a, b] = pointers.values();
		return !b ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
	}
	listen(canvas, "pointerdown", (e) => {
		if (e.button !== 0) return;
		canvas.focus({ preventScroll: true });
		canvas.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, point(e));
		dragOrigin = gesture();
		dragging = pointers.size > 1;
	});
	listen(canvas, "pointermove", (e) => {
		const p = point(e);
		if (!pointers.has(e.pointerId)) {
			if (!pointers.size && e.pointerType === "mouse") cursor(p.x, p.y);
			return;
		}
		const before = gesture();
		pointers.set(e.pointerId, p);
		const after = gesture();
		if (!dragging && Math.hypot(p.x - dragOrigin.x, p.y - dragOrigin.y) < config.dragThreshold)
			return;
		zoomPreset = null;
		dragging = true;
		canvas.classList.add("dragging");
		cam.pan(after.x - before.x, after.y - before.y);
		if (before.d && after.d) zoom(after.d / before.d, after.x, after.y);
		else move();
	});
	function end(e) {
		if (!pointers.delete(e.pointerId)) return;
		if (!pointers.size) {
			canvas.classList.remove("dragging");
			if (e.type === "pointerup" && !dragging) {
				const p = point(e),
					h = cam.at(p.x, p.y);
				choose(h.name, h.p);
			}
			dragging = false;
		}
	}
	for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
		listen(canvas, type, end);
	listen(canvas, "pointerleave", () => {
		s.hover = null;
		$v("#world-hover").hidden = true;
		draw();
	});
	listen(canvas, "dblclick", (e) => {
		const p = point(e),
			h = cam.at(p.x, p.y);
		select(h.name, h.p);
		cam.fit(config.clickFocusSpan);
		move();
	});
	listen(
		canvas,
		"wheel",
		(e) => {
			e.preventDefault();
			const p = point(e);
			const delta = e.deltaMode ? e.deltaY * config.wheelUnit : e.deltaY;
			zoom(
				clamp(Math.exp(-delta * config.zoomSensitivity), 1 / config.zoomFactor, config.zoomFactor),
				p.x,
				p.y,
			);
		},
		{ passive: false },
	);
	listen(canvas, "keydown", (e) => {
		if (e.key === "+" || e.key === "=" || e.key === "-") {
			e.preventDefault();
			zoom(e.key === "-" ? 1 / config.zoomFactor : config.zoomFactor);
			return;
		}
		const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
			e.key
		];
		if (!delta) return;
		e.preventDefault();
		const w = position(s.name, s.p),
			h = hit(w.x + delta[0], w.y + delta[1]);
		if (!coordinates(h.name)) return;
		choose(h.name, h.p);
		if (
			Math.abs(w.x - cam.c.x) * cam.c.scale >= cam.c.width / 2 - cam.c.scale ||
			Math.abs(w.y - cam.c.y) * cam.c.scale >= cam.c.height / 2 - cam.c.scale
		) {
			cam.jump(h.name, h.p);
			move();
		}
	});
	listen(form, "submit", (e) => {
		e.preventDefault();
		const input = form.elements.room,
			name = input.value.trim().toUpperCase();
		if (!coordinates(name)) {
			input.setCustomValidity("请输入房间坐标，例如 W2N2");
			input.reportValidity();
			return;
		}
		input.value = "";
		input.blur();
		locate(name);
	});
	listen(form.elements.room, "input", (e) => e.target.setCustomValidity(""));
	function showLayers(open) {
		sheet.hidden = !open;
		$v('[data-world="layers"]').setAttribute("aria-expanded", String(open));
	}
	function wide(on) {
		document.body.classList.toggle("world-wide", on);
		const btn = $v('[data-world="expand"]');
		btn.innerHTML = icon(on ? "shrink" : "expand");
		btn.title = on ? "退出专注 (Esc)" : "专注地图";
		btn.setAttribute("aria-pressed", String(on));
		btn.setAttribute("aria-label", btn.title);
	}
	listen(document, "keydown", (e) => {
		if (e.key === "Escape" && !e.target.closest?.("select, option, dialog")) {
			if (!sheet.hidden) showLayers(false);
			else wide(false);
		}
	});
	listen(document, "pointerdown", (e) => {
		if (!sheet.hidden && !e.target.closest('.layer-sheet,[data-world="layers"]')) showLayers(false);
	});
	function saveLayers() {
		try {
			localStorage.setItem(viewKey, JSON.stringify(s.layers));
		} catch {}
		draw();
	}
	listen(view, "change", (e) => {
		if (e.target.dataset.layer) {
			s.layers[e.target.dataset.layer] = e.target.checked;
			saveLayers();
		}
		if (e.target.id === "world-display") {
			s.display = e.target.value;
			draw();
		}
	});
	listen(view, "click", (e) => {
		const b = e.target.closest("button");
		if (!b) return;
		const action = b.dataset.world;
		if (action === "layers") showLayers(sheet.hidden);
		if (action === "expand") wide(!document.body.classList.contains("world-wide"));
		if (action === "reset") {
			s.layers = defaults();
			for (const input of $$("[data-layer]", sheet)) input.checked = s.layers[input.dataset.layer];
			saveLayers();
		}
		if (action === "home")
			locate(getRooms().find((r) => r.name === s.name)?.name ?? getRooms()[0]?.name ?? s.name);
		if (action === "locate") {
			zoomPreset = null;
			cam.jump(s.name, s.p);
			move();
		}
		if (action === "default") {
			zoomPreset = config.detailLimit;
			limit = config.detailLimit;
			cam.jump(s.name);
			cam.fit(config.initialSpan);
			move();
		}
		if (b.dataset.zoom) zoom(config.zoomFactor ** Number(b.dataset.zoom));
		if (b.dataset.preset) {
			zoomPreset = limit = Number(b.dataset.preset);
			fitPreset();
			move();
		}
	});
	function merge(d, now) {
		const old = rooms.get(d.name);
		rooms.delete(d.name);
		if (!d.terrain && !d.unavailable) d.terrain = old?.terrain;
		if (d.unchanged && old?.sampledAt === d.sampledAt) {
			d.objects = old.objects;
			d.changed = old.changed;
			d.moves = old.moves;
		} else if (d.objects) {
			const previous = new Map(old?.objects?.filter((o) => o.body).map((o) => [o.id, o]));
			d.moves = new Map();
			d.changed = now;
			for (const o of d.objects) {
				const from = previous.get(o.id);
				if (from && Math.max(Math.abs(from.x - o.x), Math.abs(from.y - o.y)) === 1)
					d.moves.set(o.id, from);
			}
			if (d.stream && old?.stream && d.tick === old.tick) {
				d.moves = old.moves;
				d.changed = old.changed;
			}
			if (d.visual === old?.visual) d.drawings = old?.drawings;
		}
		rooms.set(d.name, d);
		if (rooms.size > config.cacheRooms) rooms.delete(rooms.keys().next().value);
	}
	async function refresh() {
		if (signal.aborted || document.hidden || !cam.c.width) return;
		if (busy) {
			next = true;
			return;
		}
		clearTimeout(timer);
		busy = true;
		const names = cam.visible().map((v) => v.name);
		if (!names.includes(s.name)) {
			names.splice(config.maxRooms - 1);
			names.push(s.name);
		}
		// 跟踪至出口时优先请求相邻房间的对象，简图没有单位 ID。
		let priority = limit;
		if (s.follow && s.p != null) {
			const { x, y } = decode(s.p);
			if (Math.min(x, y, side - 1 - x, side - 1 - y) <= config.trackExitRange)
				priority = Math.max(limit, config.detailLimit);
		}
		const params = new URLSearchParams({
			view: key,
			focus: s.name,
			rooms: names.join(","),
			limit: priority,
			samples: names
				.map((name) => {
					const r = rooms.get(name);
					return r?.objects && !r.stream ? r.sampledAt : undefined;
				})
				.join(","),
			known: names.filter((n) => rooms.get(n)?.terrain).join(","),
		});
		let wait = interval;
		try {
			const reply = await requestJson("/api/world?" + params, { signal });
			if (signal.aborted) return;
			if (reply.tick < lastTick) rooms.clear();
			lastTick = reply.tick;
			const now = performance.now();
			for (const d of reply.rooms) merge(d, now);
			if (reply.rooms.some((d) => d.loading)) wait = config.pendingMs;
			error.textContent = reply.stale
				? "采样中断，保留最近画面"
				: rooms.get(s.name)?.stale
					? "当前房间数据暂不可用，正在重试"
					: "";
			const d = rooms.get(s.name);
			if (s.follow && d?.objects && !d.loading && params.get("focus") === s.name) {
				const found = [d, ...reply.rooms].find(
					(r) => !r.stale && r.objects?.some((o) => o.id === s.follow),
				);
				if (found) {
					missingSince = undefined;
					const u = found.objects.find((o) => o.id === s.follow);
					s.p = pack(u.x, u.y);
					if (found.name !== s.name) {
						next = true;
						s.name = found.name;
						onFocus(s.name);
					}
					const loc = position(s.name, s.p);
					if (
						!dragging &&
						(Math.abs(cam.c.x - loc.x) * cam.c.scale > cam.c.width * config.followThreshold ||
							Math.abs(cam.c.y - loc.y) * cam.c.scale > cam.c.height * config.followThreshold)
					)
						cam.jump(s.name, s.p);
				} else if (!d.stale && !reply.stale) {
					missingSince ??= now;
					if (now - missingSince >= config.trackingGraceMs) {
						s.follow = null;
						clearTimeout(messageTimer);
						s.lost = true;
						messageTimer = setTimeout(() => {
							s.lost = false;
						}, config.leaseMs);
					}
				}
			}
			inspect(rooms.get(s.name));
			status();
			draw();
		} catch (e) {
			if (!signal.aborted) error.textContent = e.message + " · 正在重试";
		} finally {
			busy = false;
			clearTimeout(timer);
			if (!signal.aborted && !document.hidden) timer = setTimeout(refresh, next ? 0 : wait);
			next = false;
		}
	}
	listen(document, "visibilitychange", () => {
		if (!document.hidden) {
			draw();
			void refresh();
		} else clearTimeout(timer);
	});
	resize();
	void refresh();
	return {
		select,
		refresh,
		draw,
		close() {
			listeners.abort();
			observer.disconnect();
			clearTimeout(timer);
			clearTimeout(messageTimer);
			cancelAnimationFrame(raf);
			document.body.classList.remove("world-wide");
		},
	};
}
