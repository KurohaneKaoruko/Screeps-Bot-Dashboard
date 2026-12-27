import settings from "./config.json" with { type: "json" };
import { side, clamp, pack, decode, position, coordinates } from "./camera.js";

const cfg = settings.world,
	style = cfg.style;
const tau = 2 * Math.PI;
const unit = (o) => o.type === "creep" || o.type === "powerCreep";
const resource = (o) =>
	["source", "energy", "mineral", "deposit", "ruin", "tombstone", "powerBank"].includes(o.type);
const tone = (o) =>
	o.mine === true ? style.friendly : o.mine === false ? style.foreign : style.neutral;
const coord = (x, y) => x >= 0 && y >= 0 && x < side && y < side;
const ratio = (o) =>
	clamp((o.store?.energy ?? o.energy ?? 0) / (o.capacity || o.energyCapacity || 1), 0, 1);

function disc(g, x, y, r, fill, stroke, width = 0.08) {
	g.beginPath();
	g.arc(x, y, r, 0, tau);
	finish(g, fill, stroke, width);
}
function finish(g, fill, stroke, width) {
	if (fill) {
		g.fillStyle = fill;
		g.fill();
	}
	if (stroke) {
		g.strokeStyle = stroke;
		g.lineWidth = width;
		g.stroke();
	}
}
function rect(g, x, y, w, h, fill, stroke, width = 0.07, r = 0.08) {
	g.beginPath();
	g.roundRect(x, y, w, h, r);
	finish(g, fill, stroke, width);
}
function polygon(g, x, y, n, r, fill, stroke, width = 0.08, angle = 0) {
	g.beginPath();
	for (let i = 0; i < n; i++) {
		const a = (tau * i) / n + angle;
		g.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r);
	}
	g.closePath();
	finish(g, fill, stroke, width);
}
function line(g, x, y, u, v, color, width) {
	g.strokeStyle = color;
	g.lineWidth = width;
	g.beginPath();
	g.moveTo(x, y);
	g.lineTo(u, v);
	g.stroke();
}
function glow(g, x, y, r, color) {
	const f = g.createRadialGradient(x, y, 0, x, y, r);
	f.addColorStop(0, color);
	f.addColorStop(1, "transparent");
	g.fillStyle = f;
	g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function text(g, txt, x, y, size, color, align = "center") {
	g.fillStyle = color;
	g.font = `600 ${size}px Arial,sans-serif`;
	g.textAlign = align;
	g.textBaseline = "middle";
	g.fillText(txt, x, y);
}

// 相邻墙格共享一条轮廓；内侧凹角用相切圆弧补齐，保证边缘与可通行格一致。
function contour(contains, radius) {
	const path = new Path2D();
	for (let y = 0; y < side; y++)
		for (let x = 0; x < side; x++) {
			const up = contains(x, y - 1),
				down = contains(x, y + 1),
				left = contains(x - 1, y),
				right = contains(x + 1, y);
			if (contains(x, y)) {
				path.roundRect(x, y, 1, 1, [
					up || left ? 0 : radius,
					up || right ? 0 : radius,
					down || right ? 0 : radius,
					down || left ? 0 : radius,
				]);
			} else {
				for (const dx of [-1, 1])
					for (const dy of [-1, 1]) {
						if (!(dx < 0 ? left : right) || !(dy < 0 ? up : down) || !contains(x + dx, y + dy))
							continue;
						const a = x + Number(dx > 0),
							b = y + Number(dy > 0);
						path.moveTo(a, b);
						path.lineTo(a - dx * radius, b);
						path.arcTo(a, b, a, b - dy * radius, radius);
						path.closePath();
					}
			}
		}
	return path;
}
function terrainTexture(data, size) {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = size;
	const g = canvas.getContext("2d", { alpha: false });
	const k = size / side;
	g.scale(k, k);
	const wall = (x, y) => coord(x, y) && !!(Number(data[y * side + x]) & 1);
	const swamp = (x, y) => coord(x, y) && Number(data[y * side + x]) === 2;
	const rock = contour(wall, 0.44),
		marsh = contour(swamp, 0.45);
	g.fillStyle = style.floor;
	g.fillRect(0, 0, side, side);
	g.save();
	g.shadowColor = "#0008";
	g.shadowBlur = k * 0.32;
	g.fillStyle = style.swamp;
	g.fill(marsh);
	g.restore();
	g.save();
	g.shadowColor = "#050507";
	g.shadowOffsetY = k * 0.1;
	g.shadowBlur = k * 0.55;
	g.fillStyle = style.wall;
	g.fill(rock);
	g.restore();
	// 仅在岩壁的外轮廓投射斜光，避免共享边出现网格线。
	const cutout = new Path2D(rock);
	cutout.rect(0, 0, side, side);
	g.save();
	g.clip(rock);
	g.fillStyle = style.wall;
	g.shadowBlur = k * 0.13;
	function innerShadow(mask, color, dy) {
		g.shadowColor = color;
		g.shadowOffsetY = k * dy;
		g.fill(mask, "evenodd");
	}
	innerShadow(cutout, style.wallLight, 0.085);
	innerShadow(cutout, style.wallShade, -0.13);
	g.restore();
	// 光照仅在地形变化时烘焙。连续噪声分布不依赖刷新频率。
	let seed = 0;
	for (let i = 0; i < data.length; i += 7) seed = (Math.imul(31, seed) + data.charCodeAt(i)) >>> 0;
	const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
	for (let i = 0; i < cfg.ambientLights; i++)
		glow(
			g,
			rand() * side,
			rand() * side,
			4 + rand() * 12,
			rand() > 0.45 ? "#00000032" : "#ffffff0d",
		);
	g.save();
	g.clip(marsh);
	for (let i = 0; i < cfg.marshLights; i++)
		glow(
			g,
			rand() * side,
			rand() * side,
			0.65 + rand() * 3,
			rand() > 0.5 ? "#929f4212" : "#0b11091a",
		);
	g.restore();
	const grain = document.createElement("canvas");
	grain.width = grain.height = cfg.noiseSize;
	const noise = grain.getContext("2d"),
		pixels = noise.createImageData(grain.width, grain.height);
	for (let i = 0; i < pixels.data.length; i += 4) {
		const v = rand() > 0.5 ? 255 : 0;
		pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
		pixels.data[i + 3] = rand() * 6;
	}
	noise.putImageData(pixels, 0, 0);
	g.save();
	g.resetTransform();
	g.fillStyle = g.createPattern(grain, "repeat");
	g.fillRect(0, 0, size, size);
	g.restore();
	// 出口标记。
	for (let i = 0; i < side; i++)
		for (const [x, y] of [
			[i, 0],
			[i, side - 1],
			[0, i],
			[side - 1, i],
		])
			if (!wall(x, y)) disc(g, x + 0.5, y + 0.5, 0.105, "#d8dbe235");
	return canvas;
}

function roads(g, objects, fill, width) {
	const cells = new Set(objects.map((o) => pack(o.x, o.y)));
	const detailed = width >= 0.25;
	if (detailed) {
		for (const { x, y } of objects) {
			rect(g, x + 0.12, y + 0.12, 0.76, 0.76, fill, "#10111488", 0.035, 0.12);
		}
	}
	g.beginPath();
	for (const { x, y } of objects) {
		for (const [dx, dy] of [
			[1, 0],
			[1, 1],
			[0, 1],
			[-1, 1],
		]) {
			if (!coord(x + dx, y + dy) || !cells.has(pack(x + dx, y + dy))) continue;
			g.moveTo(x + 0.5, y + 0.5);
			g.lineTo(x + dx + 0.5, y + dy + 0.5);
		}
	}
	g.strokeStyle = fill;
	g.lineWidth = width;
	g.lineCap = "round";
	g.stroke();
	if (detailed) {
		for (const { x, y } of objects) disc(g, x + 0.5, y + 0.5, 0.075, style.steel);
	}
}

function arc(g, x, y, r, start, end, stroke, width) {
	g.beginPath();
	g.arc(x, y, r, start, end);
	g.strokeStyle = stroke;
	g.lineWidth = width;
	g.stroke();
}

function meter(g, x, y, w, h, value, fill, back = "#08090bcc") {
	const p = clamp(value, 0, 1);
	rect(g, x, y, w, h, back, "#0008", 0.035, h * 0.45);
	if (p > 0) rect(g, x, y + h * (1 - p), w, h * p, fill, null, 0, h * 0.4);
}

function alpha(color, suffix) {
	return typeof color === "string" && /^#[\da-f]{6}$/i.test(color) ? color + suffix : color;
}

function structureStatus(g, o, x, y, scale, radius) {
	if (scale < 2.8) return;
	if (o.hitsMax) {
		const health = clamp((o.hits ?? 0) / o.hitsMax, 0, 1);
		const color = health > 0.7 ? "#78db9a" : health > 0.3 ? "#f0c56b" : "#f26d6d";
		arc(g, x, y, radius, -tau / 4, -tau / 4 + tau * health, color, 0.075);
	}
	if (scale >= 5 && (o.energyCapacity || o.capacity)) {
		const width =
			o.type === "storage" || o.type === "terminal"
				? 0.86
				: o.type === "spawn" || o.type === "container"
					? 0.68
					: 0.56;
		meter(g, x - width / 2, y + radius + 0.08, width, 0.09, ratio(o), style.energy, "#050608cc");
	}
}

function structure(g, o, scale) {
	const { type } = o,
		x = o.x + 0.5,
		y = o.y + 0.5;
	const color = tone(o),
		energy = style.energy,
		base = style.base,
		steel = style.steel;
	const load = ratio(o);
	switch (type) {
		case "source": {
			glow(g, x, y, 3.8, "#f9ef6860");
			polygon(g, x, y, 6, 0.56, "#11110b", energy, 0.08, Math.PI / 6);
			polygon(g, x, y, 6, 0.34 + 0.14 * Math.sqrt(load), energy, "#fff9b8", 0.045, Math.PI / 6);
			line(g, x - 0.27, y + 0.17, x + 0.27, y - 0.17, "#fffbd0aa", 0.06);
			break;
		}
		case "mineral":
		case "deposit": {
			const mark = o.mineralType ?? o.depositType ?? "•",
				ink = style.minerals[mark] ?? steel;
			polygon(g, x, y, 6, 0.58, "#14171a", ink, 0.08, Math.PI / 6);
			line(g, x - 0.22, y + 0.24, x + 0.22, y - 0.24, alpha(ink, "99"), 0.06);
			text(g, mark, x, y + 0.03, 0.82, ink);
			break;
		}
		case "controller": {
			glow(g, x, y, 4.6, o.level ? "#dfdff31f" : "#bfc4c517");
			polygon(g, x, y, 8, 0.8, base, color, 0.1, Math.PI / 8);
			polygon(g, x, y, 8, 0.63, "#2b2e35", "#08090b", 0.06, Math.PI / 8);
			if (o.level) {
				for (let i = 0; i < o.level; i++) {
					const a = -Math.PI / 2 + ((i - 0.5) * Math.PI) / 4;
					g.beginPath();
					g.arc(x, y, 0.65, a + 0.045, a + Math.PI / 4 - 0.045);
					g.lineWidth = 0.125;
					g.strokeStyle = color;
					g.stroke();
				}
				if (o.progressTotal) {
					arc(
						g,
						x,
						y,
						0.91,
						-tau / 4,
						-tau / 4 + tau * clamp((o.progress ?? 0) / o.progressTotal, 0, 1),
						"#ededf3",
						0.09,
					);
				}
			}
			disc(g, x, y, 0.32, "#040507", "#585b5d", 0.055);
			disc(g, x, y, 0.13, o.level ? color : steel);
			if (o.level && scale > 10) text(g, o.level, x, y, 0.5, "#e2e4ea");
			break;
		}
		case "energy": {
			const a = clamp(Math.sqrt(o.energy ?? 10) * 0.012, 0.13, 0.38);
			polygon(g, x, y, 6, a + 0.1, "#16120c", "#16120c", 0.04, Math.PI / 6);
			disc(g, x, y, a, o.resourceType === "power" ? "#fa4949" : energy, "#fff5a0", 0.04);
			break;
		}
		case "spawn": {
			glow(g, x, y, 3, "#bfffb832");
			rect(g, x - 0.73, y - 0.73, 1.46, 1.46, base, color, 0.11, 0.25);
			rect(g, x - 0.57, y - 0.57, 1.14, 1.14, "#3f454a", "#0c0e11", 0.07, 0.18);
			line(g, x - 0.42, y - 0.42, x + 0.42, y + 0.42, "#b7bdc188", 0.06);
			line(g, x + 0.42, y - 0.42, x - 0.42, y + 0.42, "#b7bdc188", 0.06);
			disc(g, x, y, 0.36, "#101215", color, 0.065);
			disc(g, x, y, 0.25 * Math.sqrt(load), energy);
			if (o.spawning) arc(g, x, y, 0.88, -tau / 4, tau * 0.72, "#dce3e5", 0.065);
			if (o.name && scale >= 6) {
				const w = o.name.length * 0.29 + 0.35;
				rect(g, x - w / 2, y - 1.43, w, 0.58, "#090c0dcf");
				text(g, o.name, x, y - 1.12, 0.48, color);
			}
			break;
		}
		case "extension":
			polygon(g, x, y, 6, 0.5, base, "#050708", 0.08, Math.PI / 6);
			polygon(g, x, y, 6, 0.35, "#55575b", "#15171a", 0.04, Math.PI / 6);
			if (load) polygon(g, x, y, 6, 0.3 * Math.sqrt(load), energy, null, 0, Math.PI / 6);
			if (scale >= 7) arc(g, x, y, 0.57, -tau / 4, -tau / 4 + tau * load, energy, 0.07);
			break;
		case "container":
		case "storage": {
			const store = type === "storage",
				w = store ? 1.18 : 0.74,
				h = store ? 1.48 : 0.94;
			if (store) polygon(g, x, y, 8, 0.94, base, color, 0.1, Math.PI / 8);
			rect(g, x - w / 2, y - h / 2, w, h, "#555455", "#121215", 0.1, store ? 0.32 : 0.07);
			for (const dx of store ? [-0.35, 0, 0.35] : [-0.2, 0.2])
				line(g, x + dx, y - h * 0.34, x + dx, y + h * 0.34, "#d5d7da55", 0.045);
			if (load)
				rect(
					g,
					x - w * 0.36,
					y + h * (0.39 - 0.78 * load),
					w * 0.72,
					h * 0.78 * load,
					energy,
					null,
					0,
					0.04,
				);
			break;
		}
		case "tower": {
			polygon(g, x, y, 8, 0.68, base, color, 0.085, Math.PI / 8);
			rect(g, x - 0.37, y - 0.39, 0.74, 0.8, steel, "#14161a", 0.06, 0.14);
			rect(g, x - 0.29, y + 0.32 - 0.6 * load, 0.58, 0.6 * load, energy);
			const a = o.actions?.find((t) => t.x != null);
			const dir = a ? Math.atan2(a.y - o.y, a.x - o.x) : -tau / 4;
			line(g, x, y - 0.1, x + Math.cos(dir) * 0.62, y + Math.sin(dir) * 0.62, "#1b1d1f", 0.4);
			line(g, x, y - 0.1, x + Math.cos(dir) * 0.62, y + Math.sin(dir) * 0.62, "#c3c6c9", 0.28);
			disc(g, x + Math.cos(dir) * 0.62, y + Math.sin(dir) * 0.62, 0.1, color);
			break;
		}
		case "link":
			polygon(g, x, y, 4, 0.63, base, color, 0.09);
			polygon(g, x, y, 4, 0.39, load ? energy : steel, "#111318", 0.04);
			line(g, x - 0.42, y, x + 0.42, y, "#edf0f055", 0.045);
			break;
		case "lab":
			polygon(g, x, y - 0.12, 6, 0.53, base, color, 0.07, Math.PI / 6);
			disc(g, x, y - 0.12, 0.33, "#827891", "#25202c", 0.05);
			rect(g, x - 0.43, y + 0.24, 0.86, 0.26, steel, base, 0.06, 0.08);
			line(g, x - 0.27, y + 0.37, x + 0.27, y + 0.37, "#ece7ff99", 0.045);
			break;
		case "terminal":
			polygon(g, x, y, 8, 0.91, base, color, 0.08, Math.PI / 8);
			polygon(g, x, y, 4, 0.7, steel);
			rect(g, x - 0.33, y - 0.33, 0.66, 0.66, base, "#090a0c", 0.05, 0.08);
			disc(g, x, y, 0.26 * Math.sqrt(load), energy);
			for (const [dx, dy] of [
				[-0.45, -0.45],
				[0.45, -0.45],
				[0.45, 0.45],
				[-0.45, 0.45],
			])
				disc(g, x + dx, y + dy, 0.06, color);
			break;
		case "factory":
			polygon(g, x, y, 8, 0.79, base, color);
			for (let i = 0; i < 8; i++)
				disc(
					g,
					x + Math.cos((tau * i) / 8) * 0.49,
					y + Math.sin((tau * i) / 8) * 0.49,
					0.135,
					steel,
				);
			disc(g, x, y, 0.28, "#b49ad9");
			break;
		case "observer":
			disc(g, x, y, 0.55, base, color);
			disc(g, x + 0.12, y - 0.05, 0.31, "#8c9299");
			disc(g, x + 0.2, y - 0.1, 0.16, base);
			arc(g, x, y, 0.72, -tau * 0.2, tau * 0.2, color, 0.06);
			break;
		case "powerSpawn":
			disc(g, x, y, 0.76, base, color, 0.1);
			polygon(g, x, y, 8, 0.54, "#3b282f", "#ff4e53", 0.13, Math.PI / 8);
			disc(g, x, y, 0.25 * Math.max(0.45, Math.sqrt(load)), energy);
			break;
		case "powerBank":
			disc(g, x, y, 0.76, base, "#ff4e53", 0.13);
			polygon(g, x, y, 6, 0.48, "#3b282f", "#ff8a67", 0.08, Math.PI / 6);
			disc(g, x, y, 0.2, energy);
			break;
		case "nuker":
			polygon(g, x, y, 8, 0.78, base, color, 0.1, Math.PI / 8);
			polygon(g, x, y, 4, 0.53, steel, "#121418", 0.06);
			line(g, x - 0.38, y + 0.38, x + 0.38, y - 0.38, energy, 0.08);
			break;
		case "portal":
			glow(g, x, y, 2.8, "#80eafa75");
			disc(g, x, y, 0.54, "#246477", "#6cfff0", 0.13);
			break;
		case "extractor":
			disc(g, x, y, 0.72, null, color, 0.065);
			line(g, x - 0.31, y - 0.31, x + 0.31, y + 0.31, color, 0.08);
			line(g, x + 0.31, y - 0.31, x - 0.31, y + 0.31, color, 0.08);
			break;
		case "constructedWall":
			rect(g, x - 0.49, y - 0.49, 0.98, 0.98, "#111115", "#7f8388", 0.08, 0.08);
			line(g, x - 0.32, y - 0.32, x + 0.32, y + 0.32, "#c5c8cc44", 0.05);
			line(g, x + 0.32, y - 0.32, x - 0.32, y + 0.32, "#0008", 0.05);
			break;
		case "ruin":
		case "tombstone":
			polygon(g, x, y, 6, 0.36, "#69666b", "#242226");
			line(g, x - 0.2, y + 0.14, x + 0.18, y - 0.17, "#d0c7d155", 0.06);
			break;
		case "constructionSite": {
			polygon(g, x, y, 4, 0.46, "#14151bcc", "#81828b", 0.05, Math.PI / 4);
			line(g, x - 0.2, y, x + 0.2, y, "#b5b8bd", 0.07);
			line(g, x, y - 0.2, x, y + 0.2, "#b5b8bd", 0.07);
			line(g, x - 0.16, y - 0.16, x + 0.16, y + 0.16, "#b5b8bd66", 0.045);
			if (o.progressTotal && o.progress) {
				arc(
					g,
					x,
					y,
					0.53,
					-tau / 4,
					-tau / 4 + tau * clamp(o.progress / o.progressTotal, 0, 1),
					color,
					0.09,
				);
			}
			if (scale > 7 && o.structureType)
				text(g, o.structureType.slice(0, 1).toUpperCase(), x, y + 0.04, 0.24, color);
			break;
		}
		default:
			polygon(g, x, y, 6, 0.49, base, color);
			disc(g, x, y, 0.2, steel);
	}
	if (
		[
			"spawn",
			"extension",
			"container",
			"storage",
			"tower",
			"link",
			"lab",
			"terminal",
			"factory",
			"observer",
			"powerSpawn",
			"nuker",
			"extractor",
		].includes(type)
	)
		structureStatus(
			g,
			o,
			x,
			y,
			scale,
			type === "storage"
				? 1
				: type === "terminal"
					? 0.92
					: type === "spawn"
						? 0.78
						: type === "extension"
							? 0.48
							: type === "container"
								? 0.53
								: type === "tower"
									? 0.7
									: type === "link"
										? 0.64
										: type === "lab"
											? 0.55
											: type === "factory"
												? 0.82
												: type === "powerSpawn" || type === "nuker"
													? 0.82
													: type === "extractor"
														? 0.78
														: 0.76,
		);
}

function creep(g, o, x, y, scale) {
	const edge = tone(o),
		body = Object.entries(o.body ?? {});
	const total = body.reduce((a, b) => a + b[1], 0);
	const radius = o.type === "powerCreep" ? 0.52 : 0.44;
	if (o.type === "powerCreep") polygon(g, x, y, 6, 0.65, "#ac3750", edge, 0.08);
	disc(g, x, y, radius, style.base, edge, 0.08);
	if (total && scale > 3) {
		let start = -tau / 4;
		for (const [k, n] of body) {
			const end = start + (tau * n) / total;
			g.beginPath();
			g.arc(x, y, radius * 0.76, start, end);
			g.lineWidth = scale > 8 ? 0.15 : 0.12;
			g.strokeStyle = style.parts[k] ?? style.steel;
			g.stroke();
			start = end;
		}
	}
	const carried = Object.values(o.store ?? {}).reduce((a, n) => a + n, 0);
	if (carried)
		disc(
			g,
			x,
			y,
			0.23 * Math.sqrt(Math.min(1, carried / (o.capacity || carried))),
			o.store.energy ? style.energy : "#ad9be9",
		);
	if (o.fatigue > 0)
		arc(
			g,
			x,
			y,
			radius + 0.11,
			-tau / 4,
			-tau / 4 + tau * clamp(o.fatigue / 2, 0, 1),
			"#f4c66d",
			0.07,
		);
	if (o.blocked > 0) arc(g, x, y, radius + 0.16, -tau / 4, tau * 0.65, "#f06d6d", 0.08);
	if (o.remote && scale > 7) arc(g, x, y, radius + 0.21, -tau / 4, tau * 0.55, "#a888ef", 0.055);
	if (scale > 8 && (o.unitCode || o.name))
		text(g, String(o.unitCode ?? o.name).slice(0, 2), x, y + 0.04, 0.24, "#f1f3f5");
}

function effects(g, o, x, y, scale) {
	for (const a of o.actions ?? []) {
		const color = style.actions[a.kind];
		if (!color || !coord(a.x, a.y)) continue;
		if (unit(o) && Math.max(Math.abs(a.x - o.x), Math.abs(a.y - o.y)) > cfg.maxUnitActionRange)
			continue;
		const tx = a.x + 0.5,
			ty = a.y + 0.5;
		line(g, x, y, tx, ty, color + "45", 0.26);
		line(g, x, y, tx, ty, color, 0.085);
		disc(g, tx, ty, 0.12, color);
	}
	if (o.say && scale > 13) {
		const w = o.say.length * 0.34 + 0.6;
		rect(g, x - w / 2, y - 1.43, w, 0.73, "#e0e1e4", "#16161a", 0.05, 0.2);
		text(g, o.say, x, y - 1.04, 0.53, "#17171c");
	}
}

function visualRows(raw) {
	const rows = [];
	if (raw)
		for (const row of raw.split("\n", cfg.maxVisualItems)) {
			if (!row) continue;
			try {
				const v = JSON.parse(row);
				if (v?.t) rows.push(v);
			} catch {
				/* 单条数据不完整 */
			}
		}
	return rows;
}

// 使用游戏坐标系，仅解释绘图原语；文本不进入 HTML。
function visual(g, rows) {
	g.save();
	g.translate(0.5, 0.5);
	g.lineCap = "butt";
	for (const e of rows) {
		const s = e.s ?? {};
		g.globalAlpha = clamp(s.opacity ?? 1, 0, 1);
		g.setLineDash(
			s.lineStyle === "dashed" ? [0.5, 0.25] : s.lineStyle === "dotted" ? [0.1, 0.15] : [],
		);
		g.fillStyle = "#fff";
		g.strokeStyle = "#fff";
		const fill = s.fill === "transparent" ? null : (s.fill ?? "#fff");
		switch (e.t) {
			case "l":
				line(g, e.x1, e.y1, e.x2, e.y2, s.color ?? "#fff", s.width ?? 0.1);
				break;
			case "c":
				disc(g, e.x, e.y, clamp(s.radius ?? 0.15, 0, side), fill, s.stroke, s.strokeWidth ?? 0.1);
				break;
			case "r":
				rect(g, e.x, e.y, e.w, e.h, fill, s.stroke, s.strokeWidth ?? 0.1, 0);
				break;
			case "p": {
				if (!Array.isArray(e.points)) break;
				g.beginPath();
				for (const p of e.points) if (p) g.lineTo(p[0] ?? p.x, p[1] ?? p.y);
				finish(g, fill, s.stroke, s.strokeWidth ?? 0.1);
				break;
			}
			case "t": {
				const font = String(s.font ?? 0.7),
					size = clamp(Number(font.match(/[\d.]+/)?.[0]) || 0.7, 0.1, cfg.maxVisualFont);
				g.font = `${font.includes("bold") ? "bold " : ""}${size}px ${/mono|Consolas/i.test(font) ? "monospace" : "Arial,sans-serif"}`;
				const txt = String(e.text ?? "");
				g.textAlign = s.align ?? "center";
				g.textBaseline = "alphabetic";
				if (s.backgroundColor) {
					const w = g.measureText(txt).width,
						p = s.backgroundPadding ?? 0.3;
					g.fillStyle = s.backgroundColor;
					g.fillRect(
						e.x - p - (s.align === "left" ? 0 : s.align === "right" ? w : w / 2),
						e.y - size - p,
						w + p * 2,
						size + 2 * p,
					);
				}
				if (s.stroke) {
					g.strokeStyle = s.stroke;
					g.lineWidth = s.strokeWidth ?? 0.1;
					g.strokeText(txt, e.x, e.y);
				}
				g.fillStyle = s.color ?? "#fff";
				g.fillText(txt, e.x, e.y);
				break;
			}
		}
	}
	g.restore();
}

function mapDots(g, points, layers) {
	if (layers.road && points.road) roads(g, points.road.map(decode), style.map.road, 0.3);
	for (const [k, list] of Object.entries(points)) {
		if (k === "road") continue;
		const layer = ["source", "mineral", "power", "deposit"].includes(k) ? "resource" : "building";
		if (!layers[layer]) continue;
		const color = style.map[k] ?? style.steel;
		for (const p of list) {
			const { x, y } = decode(p);
			if (k === "source") {
				glow(g, x + 0.5, y + 0.5, 3.8, "#f9ef6860");
				rect(g, x + 0.16, y + 0.16, 0.68, 0.68, color, style.base, 0.13, 0.12);
			} else if (k === "controller")
				polygon(g, x + 0.5, y + 0.5, 8, 0.73, style.base, color, 0.1, Math.PI / 8);
			else if (k === "wall") rect(g, x, y, 1, 1, color);
			else disc(g, x + 0.5, y + 0.5, 0.38, color, style.base, 0.075);
		}
	}
}

function overlays(g, d, layers) {
	if (layers.trunk && d.trunk) roads(g, d.trunk.map(decode), style.trunk, 0.15);
	if (layers.plan)
		for (const [kind, points] of Object.entries(d.plans ?? {}))
			for (const p of points) {
				const { x, y } = decode(p);
				rect(
					g,
					x + 0.08,
					y + 0.08,
					0.84,
					0.84,
					null,
					kind === "road" ? "#c0c5c989" : "#b59cffdb",
					0.075,
				);
			}
	if (layers.heat)
		for (const o of d.hotspots ?? [])
			glow(g, o.x + 0.5, o.y + 0.5, clamp(0.4 + o.freq * 0.09, 0.4, 2.5), "#fc6849cc");
	if (layers.flag)
		for (const o of d.flags ?? []) {
			const x = o.x + 0.5,
				y = o.y + 0.5;
			line(g, x, y, x, y - 1, "#eee", 0.08);
			rect(g, x, y - 1.2, 0.9, 0.65, settings.flagColors[o.color], "#0d0d0e", 0.04);
			disc(g, x + 0.45, y - 0.9, 0.17, settings.flagColors[o.secondary]);
		}
}

function drawObjects(g, d, scale, layers, now) {
	if (d.points) {
		mapDots(g, d.points, layers);
		return false;
	}
	if (!d.objects) return false;
	const units = [],
		paving = [],
		things = [],
		ramps = [];
	for (const o of d.objects) {
		if (!coord(o.x, o.y)) continue;
		if (o.type === "road") {
			if (layers.road) paving.push(o);
		} else if (o.type === "rampart") {
			if (layers.building) ramps.push(o);
		} else if (unit(o)) {
			if (layers.unit) units.push(o);
		} else if (
			layers[o.type === "constructionSite" ? "site" : resource(o) ? "resource" : "building"]
		)
			things.push(o);
	}
	if (paving.length) roads(g, paving, style.road, 0.31);
	if (ramps.length) {
		const tiles = new Set(ramps.map((o) => pack(o.x, o.y)));
		for (const o of ramps) {
			const { x, y } = o;
			const border = tone(o),
				health = o.hitsMax ? clamp((o.hits ?? 0) / o.hitsMax, 0, 1) : 1;
			g.fillStyle = border;
			g.globalAlpha = 0.1 + health * 0.18;
			g.fillRect(x, y, 1, 1);
			g.globalAlpha = 1;
			for (const [dx, dy] of [
				[-1, 0],
				[1, 0],
				[0, 1],
				[0, -1],
			]) {
				if (coord(x + dx, y + dy) && tiles.has(pack(x + dx, y + dy))) continue;
				const u = x + 0.5 + dx * 0.48,
					v = y + 0.5 + dy * 0.48;
				line(
					g,
					u - dy * 0.5,
					v - dx * 0.5,
					u + dy * 0.5,
					v + dx * 0.5,
					border,
					0.06 + health * 0.06,
				);
			}
			if (scale > 6 && o.hitsMax)
				arc(g, x + 0.5, y + 0.5, 0.34, -tau / 4, -tau / 4 + tau * health, border, 0.06);
		}
	}
	for (const o of things) structure(g, o, scale);
	const t = clamp((now - d.changed) / cfg.moveMs, 0, 1);
	let moving = false;
	for (const o of units) {
		let x = o.x + 0.5,
			y = o.y + 0.5;
		const from = d.moves?.get(o.id);
		if (from && t < 1 && scale > cfg.minMotionPx) {
			moving = true;
			x += (from.x - o.x) * (1 - t) ** 2;
			y += (from.y - o.y) * (1 - t) ** 2;
		}
		if (layers.effect) effects(g, o, x, y, scale);
		creep(g, o, x, y, scale);
	}
	if (layers.effect)
		for (const o of things) if (o.actions?.length) effects(g, o, o.x + 0.5, o.y + 0.5, scale);
	overlays(g, d, layers);
	if (layers.visual && d.visual) {
		d.drawings ??= visualRows(d.visual);
		visual(g, d.drawings);
	}
	return moving;
}

function grid(g) {
	g.beginPath();
	for (let i = 1; i < side; i++) {
		g.moveTo(i, 0);
		g.lineTo(i, side);
		g.moveTo(0, i);
		g.lineTo(side, i);
	}
	g.strokeStyle = "#fff2";
	g.lineWidth = 0.04;
	g.stroke();
}
function selection(g, cam, state, rooms) {
	const { c } = cam,
		s = c.scale;
	const project = (name, p) => {
		const w = position(name, p);
		return { x: (w.x - c.x) * s + c.width / 2, y: (w.y - c.y) * s + c.height / 2 };
	};
	function outline(name, p, color, width) {
		const a = project(name, p),
			size = Math.max(6, s * 1.14);
		rect(g, a.x - size / 2, a.y - size / 2, size, size, null, color, width, 1);
	}
	const d = rooms.get(state.name);
	if (d && state.follow && state.layers.unit) {
		const u = d.objects?.find((o) => o.id === state.follow),
			task = u?.mine && d.tasks?.find((t) => t.active && t.assignedTo === u.name);
		if (task) {
			let at = project(d.name, pack(u.x, u.y));
			for (const type of ["target", "dest"]) {
				const point = d.objects.find((o) => o.id === task[type + "Id"]) ?? task[type + "Pos"];
				if (!point || !coord(point.x, point.y) || !coordinates(point.roomName ?? d.name)) continue;
				const name = point.roomName ?? d.name,
					p = pack(point.x, point.y),
					next = project(name, p);
				g.setLineDash([5, 4]);
				line(g, at.x, at.y, next.x, next.y, "#fff6c7", 1.3);
				g.setLineDash([]);
				outline(name, p, "#fff6c7", 1.4);
				at = next;
			}
		}
	}
	if (state.p != null) {
		outline(state.name, state.p, "#000b", 3);
		outline(state.name, state.p, "#f9faff", 1.45);
	}
	if (state.hover) outline(state.hover.name, state.hover.p, "#fffc", 1);
}

export function painter(canvas) {
	const g = canvas.getContext("2d", { alpha: false });
	const textures = new Map();
	let pixels = 0;
	function texture(room, resolution) {
		const key = room.name + ":" + resolution;
		let item = textures.get(key);
		textures.delete(key);
		if (!item || item.data !== room.terrain) {
			if (item) pixels -= resolution ** 2;
			item = { canvas: terrainTexture(room.terrain, resolution), data: room.terrain };
			pixels += resolution ** 2;
		}
		textures.set(key, item);
		while (pixels > cfg.texturePixels && textures.size > 1) {
			const first = textures.keys().next().value;
			pixels -= textures.get(first).canvas.width ** 2;
			textures.delete(first);
		}
		return item.canvas;
	}
	return (cam, rooms, state, now) => {
		const { c } = cam,
			dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
		const width = Math.round(c.width * dpr),
			height = Math.round(c.height * dpr);
		if (!width || !height) return false;
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
		g.fillStyle = style.background;
		g.fillRect(0, 0, c.width, c.height);
		let moving = false;
		const visible = cam.visible();
		const allowed = cfg.tileTextures.filter(
			(size) => size ** 2 * visible.length <= cfg.texturePixels,
		);
		const ideal = c.scale * side * dpr * cfg.mapPixelRatio;
		const resolution =
			allowed.find((size) => size >= ideal) ?? allowed.at(-1) ?? cfg.tileTextures[0];
		for (const view of visible) {
			const { name, x, y, size } = view,
				d = rooms.get(name),
				focus = name === state.name;
			if (d?.unavailable) continue;
			if (d?.terrain) g.drawImage(texture(d, resolution), x, y, size + 0.4, size + 0.4);
			if (d) {
				g.save();
				g.translate(x, y);
				g.scale(c.scale, c.scale);
				g.beginPath();
				g.rect(0, 0, side, side);
				g.clip();
				if (state.layers.grid) grid(g);
				if (drawObjects(g, d, c.scale, state.layers, now)) moving = true;
				g.restore();
			}
			g.strokeStyle = "#71768069";
			g.lineWidth = 1;
			g.strokeRect(x, y, size, size);
			if (focus) {
				g.strokeStyle = style.focus;
				g.lineWidth = 1.35;
				g.strokeRect(x + 0.75, y + 0.75, size - 1.5, size - 1.5);
			}
			if (state.layers.label && size > cfg.labelMinPx) {
				const font = clamp(size * 0.039, 11, 17);
				const right = !!(d?.visual && state.layers.visual);
				const owner =
					state.display === "owner"
						? d?.owner
						: state.display === "level"
							? d?.objects?.find((o) => o.type === "controller")?.level
							: null;
				const title =
					name + (owner ? `  ·  ${state.display === "level" ? "RCL " : ""}${owner}` : "");
				g.save();
				g.beginPath();
				g.rect(x, y, size, size);
				g.clip();
				g.shadowColor = "#000";
				g.shadowBlur = 4;
				const px = right ? x + size - 10 : x + 10,
					py = y + font * 1.06;
				const tint = d?.stale
					? style.stale
					: d?.stream
						? style.stream
						: d?.points
							? style.summary
							: d?.sampledAt || d?.owned
								? style.sample
								: null;
				if (tint) disc(g, px, py, font * 0.22, tint);
				text(
					g,
					title,
					px + (right ? -1 : 1) * font * 0.56,
					py,
					font,
					focus ? "#bbd6ff" : "#c5c8cacc",
					right ? "right" : "left",
				);
				g.restore();
			}
			if (!d?.terrain) {
				text(g, d?.stale ? "暂无地形" : "加载中…", x + size / 2, y + size / 2, 12, "#888f99");
			}
		}
		selection(g, cam, state, rooms);
		return moving;
	};
}
