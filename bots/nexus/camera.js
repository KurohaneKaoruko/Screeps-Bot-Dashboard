import settings from "./config.json" with { type: "json" };
const config = settings.world;
export const side = settings.maxRoomCoord + 1;
export const pack = (x, y) => (x << 6) | y;
export const decode = (p) => ({ x: p >> 6, y: p & 63 });
export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));

// W0/E0 与 N0/S0 之间没有额外的零号房间。
export function coordinates(name) {
	const m = /^([WE])(0|[1-9]\d*)([NS])(0|[1-9]\d*)$/.exec(name);
	if (!m || Number(m[2]) > config.maxRoomIndex || Number(m[4]) > config.maxRoomIndex) return null;
	return {
		x: m[1] === "W" ? -1 - Number(m[2]) : Number(m[2]),
		y: m[3] === "N" ? -1 - Number(m[4]) : Number(m[4]),
	};
}
export function roomName(x, y) {
	return (x < 0 ? "W" + (-1 - x) : "E" + x) + (y < 0 ? "N" + (-1 - y) : "S" + y);
}
export function position(name, p) {
	const room = coordinates(name),
		point = p == null ? { x: side / 2 - 0.5, y: side / 2 - 0.5 } : decode(p);
	return { x: room.x * side + point.x + 0.5, y: room.y * side + point.y + 0.5 };
}
export function hit(x, y) {
	const rx = Math.floor(x / side),
		ry = Math.floor(y / side);
	return { name: roomName(rx, ry), p: pack(Math.floor(x) - rx * side, Math.floor(y) - ry * side) };
}
export function camera(origin) {
	const c = { ...position(origin), width: 0, height: 0, scale: 1 };
	function limit() {
		const { width, height } = c;
		let min = Math.max(config.minCellPx, Math.max(width, height) / side / (config.maxRooms - 1));
		// 为视口两端不足一间的边缘留出位置。
		while (
			(Math.ceil(width / (min * side)) + 1) * (Math.ceil(height / (min * side)) + 1) >
			config.maxRooms
		)
			min *= 1.04;
		c.scale = clamp(c.scale, min, config.maxCellPx);
		const edge = (config.maxRoomIndex + 1) * side;
		c.x = clamp(c.x, -edge + width / c.scale / 2, edge - width / c.scale / 2);
		c.y = clamp(c.y, -edge + height / c.scale / 2, edge - height / c.scale / 2);
	}
	function project(x, y) {
		return { x: c.x + (x - c.width / 2) / c.scale, y: c.y + (y - c.height / 2) / c.scale };
	}
	function at(x, y) {
		const w = project(x, y);
		return hit(w.x, w.y);
	}
	function jump(name, p = null) {
		Object.assign(c, position(name, p));
		limit();
	}
	function fit(span) {
		c.scale = Math.min(c.width, c.height) / (span * side);
		limit();
	}
	function resize(width, height) {
		const first = !c.width;
		Object.assign(c, { width, height });
		if (first) fit(config.initialSpan);
		else limit();
	}
	function pan(dx, dy) {
		c.x -= dx / c.scale;
		c.y -= dy / c.scale;
		limit();
	}
	function zoom(factor, x = c.width / 2, y = c.height / 2) {
		const before = project(x, y);
		c.scale *= factor;
		limit();
		const after = project(x, y);
		c.x += before.x - after.x;
		c.y += before.y - after.y;
		limit();
	}
	function visible() {
		const start = project(0, 0),
			end = project(c.width, c.height);
		const list = [];
		for (let y = Math.floor(start.y / side); y < Math.ceil(end.y / side); y++)
			for (let x = Math.floor(start.x / side); x < Math.ceil(end.x / side); x++) {
				const name = roomName(x, y);
				if (!coordinates(name)) continue;
				const dx = x * side - start.x,
					dy = y * side - start.y;
				const ax = Math.abs(x + 0.5 - c.x / side),
					ay = Math.abs(y + 0.5 - c.y / side);
				list.push({
					name,
					x: dx * c.scale,
					y: dy * c.scale,
					size: side * c.scale,
					ring: Math.max(ax, ay),
					dist: ax * ax + ay * ay,
				});
			}
		return list.sort((a, b) => a.ring - b.ring || a.dist - b.dist);
	}
	return { c, at, visible, jump, fit, resize, pan, zoom };
}
