import { commands, types } from "./catalog.js";
import config from "./config.json" with { type: "json" };

const methods = new Map(commands.map((item) => [item.id, item]));
function parse(key, value) {
	const [label, type, choices] = types[key];
	const invalid = () => {
		throw Error(`请检查「${label}」`);
	};
	if (typeof value !== "string" || value.length > config.maxText) invalid();
	const text = value.trim();
	if (!text) invalid();
	if (type === "choice") {
		if (!choices.includes(text)) invalid();
		if (key === "enable") return text === "true";
		return /^\d+$/.test(text) ? Number(text) : text;
	}
	if (type === "text") return text;
	if (type === "word") {
		if (!/^[a-zA-Z0-9_-]+$/.test(text) || text in Object.prototype || text === "prototype")
			invalid();
		return text;
	}
	if (type === "rooms") {
		const list = text.split(/[，,\s]+/).map((n) => parse("room", n));
		if (list.length > config.maxInputs) invalid();
		return list;
	}
	if (type === "room" || type === "shardRoom") {
		if (
			!(type === "room" ? /^[WE]\d+[NS]\d+$/ : /^(?:[a-zA-Z0-9_-]+\/)?[WE]\d+[NS]\d+$/).test(text)
		)
			invalid();
		return text;
	}
	if (type === "body") {
		if (
			!/^(?:(?:cl|[mwcarht])[1-9]\d*)+$/.test(text) ||
			text.match(/\d+/g).reduce((s, n) => s + Number(n), 0) > config.maxBody
		)
			invalid();
		return text;
	}
	if (["object", "array", "desired", "thresholds"].includes(type)) {
		let obj;
		try {
			obj = JSON.parse(text, (k, v) => {
				if (
					["__proto__", "prototype", "constructor"].includes(k) ||
					(typeof v === "number" && !Number.isFinite(v))
				)
					invalid();
				return v;
			});
		} catch {
			invalid();
		}
		if (type === "array") {
			if (!Array.isArray(obj) || obj.length > config.maxInputs) invalid();
			return obj;
		}
		if (!obj || typeof obj !== "object" || Array.isArray(obj)) invalid();
		if (type !== "object") {
			const allowed =
				type === "desired" ? ["claimer", "builder", "carry", "upgrader"] : ["source", "target"];
			if (
				Object.entries(obj).some(
					([k, n]) =>
						!allowed.includes(k) ||
						!Number.isSafeInteger(n) ||
						n < 0 ||
						(type === "desired" && n > config.maxSpawn),
				)
			)
				invalid();
		}
		return obj;
	}
	if (type === "pattern" && text === "+") return text;
	const n = Number(text);
	if (
		!Number.isFinite(n) ||
		n < 0 ||
		n > Number.MAX_SAFE_INTEGER ||
		(type !== "decimal" && !Number.isSafeInteger(n))
	)
		invalid();
	if (["count", "color", "positive", "pattern"].includes(type) && !n) invalid();
	if (
		(type === "coord" && n > config.maxRoomCoord) ||
		(type === "color" && n >= config.flagColors.length) ||
		(type === "count" && n > config.maxSpawn) ||
		(type === "pattern" && n > config.maxRange)
	)
		invalid();
	return n;
}

const quote = (v) =>
	v === undefined
		? "undefined"
		: JSON.stringify(v)
				.replace(/\u2028/g, "\\u2028")
				.replace(/\u2029/g, "\\u2029");
const call = (name, args) => {
	while (args.length && args.at(-1) === undefined) args.pop();
	return `${name}(${args.map(quote).join(", ")})`;
};
export function compileCommand(id, values = {}) {
	const item = methods.get(id);
	if (!item || !values || typeof values !== "object" || Array.isArray(values))
		throw Error("未知指令或参数");
	if (Object.keys(values).some((k) => !item.fields.some((f) => f.key === k)))
		throw Error("不支持的参数");
	const result = {};
	const args = [];
	for (const { key, optional } of item.fields) {
		const raw = values[key];
		if (optional && (raw === undefined || raw === "")) {
			if (!["args", "rooms"].includes(key)) args.push(undefined);
			continue;
		}
		const value = parse(key, raw);
		result[key] = value;
		if (["args", "rooms"].includes(key)) args.push(...value);
		else args.push(value);
	}
	const { room, res, price, amount, limit, x, y, flag, color, secondary } = result;
	if (id === "event.add")
		return `event.add({life:${quote(result.phase ?? "tick")},when:${result.delay},times:1,exec:()=>${compileCommand(result.scheduled, result.fields)}})`;
	if (id === "room.setram" && !result.hits) throw Error("维修上限必须大于零");
	if (id === "flag.create" && secondary && !color) throw Error("请先选择主色");
	if ((x == null) !== (y == null)) throw Error("坐标需要同时填写 X、Y");
	if (id === "resource.transport.task" && result.source === result.sink)
		throw Error("来源与目的地相同");
	if (id === "b2b.key") return 'b2b.key().split(" (")[0]';
	if (id === "terminal.show") return call(id, [{ roomName: room, type: res }]);
	if (id === "market.buy" || id === "market.sell")
		return call(id, [
			{
				roomName: room,
				type: res,
				amount,
				price,
				[id === "market.buy" ? "maxPrice" : "minPrice"]: limit,
			},
		]);
	if (id === "flag.list")
		return "Object.values(Game.flags).map(f=>({name:f.name,pos:f.pos,color:f.color,secondaryColor:f.secondaryColor}))";
	if (id === "flag.create")
		return call(`Game.rooms[${quote(room)}].createFlag`, [x, y, flag, color, secondary]);
	if (id === "flag.remove") return call(`Game.flags[${quote(flag)}].remove`, []);
	if (id === "flag.move")
		return `Game.flags[${quote(flag)}].setPosition(new RoomPosition(${x},${y},${quote(room)}))`;
	if (id === "flag.color") return call(`Game.flags[${quote(flag)}].setColor`, [color, secondary]);
	if (item.group === "help") return id;
	return call(item.id, args);
}
