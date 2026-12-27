import config from "./config.json" with { type: "json" };
import { roomObject, publicControl } from "./room.mjs";
import { mapPoints } from "./world.mjs";

// 房间流的第一帧是全量对象表，此后为嵌套差量；顶层 null 表示对象消失。
export function mergeFrame(base, patch) {
	for (const [key, value] of Object.entries(patch)) {
		if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
		if (value == null) {
			delete base[key];
			continue;
		}
		if (typeof value === "object" && !Array.isArray(value)) {
			if (!base[key] || typeof base[key] !== "object") base[key] = {};
			mergeFrame(base[key], value);
		} else base[key] = value;
	}
	return base;
}

// 房间流中的旗帜是独立的全量字符串，不参与对象差量合并。
function roomFlags(room, raw) {
	if (typeof raw !== "string" || !raw) return [];
	const flags = [];
	for (const row of raw.split("|")) {
		const [encoded, ...fields] = row.split("~");
		if (!encoded || fields.length !== 4 || fields.some((v) => !/^\d+$/.test(v))) continue;
		const [color, secondary, x, y] = fields.map(Number);
		if (x > config.maxRoomCoord || y > config.maxRoomCoord) continue;
		if (![color, secondary].every((v) => v > 0 && v < config.flagColors.length)) continue;
		const name = encoded.replace(/\$VLINE\$/g, "|").replace(/\$TILDE\$/g, "~");
		flags.push({ room, name, color, secondary, x, y });
	}
	return flags;
}

const tag = "NX-PANEL:";
const clean = (text) =>
	String(text)
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/?(?:span|div|a|font|b|i|strong|small)(?:\s[^>]*)?>/gi, "")
		.slice(0, config.maxLineChars);
export function wrap(expression, id) {
	const prefix = JSON.stringify(tag + id + ":");
	return `(()=>{try{const v=(${expression});return ${prefix}+JSON.stringify({tick:Game.time,error:v instanceof Error||typeof v==='number'&&v<0,value:v instanceof Error?v.message:v})}catch(e){return ${prefix}+JSON.stringify({tick:Game.time,error:true,value:String(e)})}})()`;
}

export function openStream(target, { connect, decode, randomId, terminate }) {
	const user = `user:${target.userId}`;
	const sharded = target.sharded;
	const logs = [],
		pending = new Map(),
		frames = new Map();
	let online = false,
		closed = false,
		ws,
		retry,
		watch,
		lastEvent = 0,
		vitals;
	const names = new Set();
	const maps = new Set(),
		summaries = new Map(),
		declined = new Map(),
		interests = new Map();
	let owned = [];
	const send = (text) => {
		if (ws.readyState === 1) ws.send(JSON.stringify([text]));
	};
	const channelFor = (kind, name) => kind + ":" + (sharded ? target.shard + "/" : "") + name;
	function append(kind, text) {
		logs.push({ kind, text: clean(text), at: Date.now() });
		if (logs.length > config.maxLogLines) logs.shift();
	}
	function reconcile(kind, current, cache, desired) {
		for (const name of current)
			if (!desired.has(name)) {
				if (online) send("unsubscribe " + channelFor(kind, name));
				current.delete(name);
				cache.delete(name);
			}
		for (const name of desired)
			if (!current.has(name)) {
				current.add(name);
				if (online) send("subscribe " + channelFor(kind, name));
			}
	}
	// 详细流额度留给己方及正在检查的房间，其余视口共用轻量地图流。
	function reconcileRooms() {
		const now = Date.now();
		for (const [key, v] of interests) if (v.until <= now) interests.delete(key);
		const views = [...interests.values()];
		const wanted = new Set([
			...owned.slice(0, 1),
			...views.map((v) => v.focus).filter(Boolean),
			...owned,
			...views.map((v) => v.active).filter(Boolean),
		]);
		for (const [name, until] of declined) {
			if (until <= now) declined.delete(name);
			else wanted.delete(name);
		}
		const live = new Set([...wanted].slice(0, config.world.roomStreams));
		const pixels = new Set(views.flatMap((v) => v.rooms).filter((n) => !live.has(n)));
		reconcile("room", names, frames, live);
		reconcile("roomMap2", maps, summaries, new Set([...pixels].slice(0, config.world.maxRooms)));
	}
	function setRooms(next) {
		owned = next;
		reconcileRooms();
	}
	function watchRooms(key, focus, rooms, active) {
		interests.set(key, { focus, rooms, active, until: Date.now() + config.world.leaseMs });
		if (interests.size > config.world.maxViews) interests.delete(interests.keys().next().value);
		reconcileRooms();
	}
	function flags(name) {
		const frame = frames.get(name);
		if (frame && Date.now() - frame.at <= config.socketTimeoutMs) return frame.flags;
	}
	function room(name, detail, external = false) {
		const f = frames.get(name);
		if (
			!f ||
			!Number.isFinite(f.tick) ||
			f.tick < detail.tick ||
			Date.now() - f.at > config.socketTimeoutMs
		)
			return detail;
		const units = new Map(detail.objects.filter((o) => o.mine && o.name).map((o) => [o.name, o]));
		const objects = Object.entries(f.objects)
			.filter(([, o]) => o?.type)
			.map(([id, o]) => roomObject({ ...o, _id: id }, target.userId, units.get(o.name), f.users));
		if (!external && !objects.some((o) => o.type === "controller" && o.mine)) return detail;
		const info = publicControl(Object.values(f.objects), f.users);
		for (const key of Object.keys(info)) if (info[key] == null) delete info[key];
		return {
			...detail,
			...info,
			objects,
			tick: f.tick,
			memoryTick: detail.tick,
			stream: true,
			flags: f.flags,
			visual: f.visual,
		};
	}
	function consume(line) {
		if (!line.startsWith(tag)) {
			append("result", line);
			return;
		}
		const end = line.indexOf(":", tag.length),
			id = line.slice(tag.length, end),
			entry = pending.get(id);
		if (!entry) return;
		let reply;
		try {
			reply = JSON.parse(line.slice(end + 1));
		} catch {
			return;
		}
		const text = clean(
			typeof reply.value === "string"
				? reply.value
				: (JSON.stringify(reply.value) ?? "无返回值，请查看日志"),
		);
		append(reply.error ? "error" : "result", `${entry.action} @${reply.tick} · ${text}`);
		entry.finish({ status: reply.error ? "error" : "returned", tick: reply.tick, text });
	}
	function receive(msg) {
		if (typeof msg === "string") {
			if (msg.startsWith("auth failed")) terminate(ws);
			if (!msg.startsWith("auth ok")) return;
			target.token = msg.split(" ")[2] || target.token;
			send(`subscribe ${user}/console`);
			send(`subscribe ${user}/cpu`);
			for (const name of names) send("subscribe " + channelFor("room", name));
			for (const name of maps) send("subscribe " + channelFor("roomMap2", name));
			online = true;
			append("system", "游戏控制台已连接");
			return;
		}
		if (!Array.isArray(msg)) return;
		const [channel, payload] = msg;
		if (!payload || (payload.shard && sharded && payload.shard !== target.shard)) return;
		if (channel === user + "/console") {
			if (payload.error) append("error", payload.error);
			for (const line of payload.messages?.log ?? []) append("log", line);
			for (const line of payload.messages?.results ?? []) consume(String(line));
		} else if (channel === user + "/cpu") {
			vitals = {
				at: Date.now(),
				cpu: Number.isFinite(payload.cpu) ? payload.cpu : undefined,
				memory: Number.isFinite(payload.memory) ? payload.memory : undefined,
				bucket: Number.isFinite(payload.bucket) ? payload.bucket : undefined,
			};
		} else if (channel.startsWith("err@room:")) {
			const roomName = channel.slice(9).split("/").at(-1);
			if (names.has(roomName)) {
				declined.set(roomName, Date.now() + config.world.retryMs);
				reconcileRooms();
			}
		} else if (channel.startsWith("roomMap2:")) {
			const name = channel.slice(9).split("/").at(-1);
			if (maps.has(name))
				summaries.set(name, { at: Date.now(), points: mapPoints(payload, target.userId) });
		} else if (channel.startsWith("room:") && payload.objects) {
			const name = channel.slice(5).split("/").at(-1);
			if (!names.has(name)) return;
			let frame = frames.get(name);
			if (!frame || payload.gameTime == null || payload.gameTime < frame.tick)
				frame = { objects: Object.create(null), users: Object.create(null) };
			for (const [id, u] of Object.entries(payload.users ?? {}))
				if (typeof u?.username === "string") frame.users[id] = { username: u.username };
			mergeFrame(frame.objects, payload.objects);
			frame.visual =
				typeof payload.visual === "string"
					? payload.visual.slice(0, config.world.maxVisualChars)
					: undefined;
			frame.flags = roomFlags(name, payload.flags);
			frame.at = Date.now();
			frame.tick = payload.gameTime;
			frames.set(name, frame);
		}
	}
	// 只有手动操作请求提供提交函数。订阅、重连和快照采样均无提交入口。
	async function execute(action, expression, post) {
		if (!online) throw Error("控制台连接中，尚未提交");
		const id = randomId(10);
		let accepted = false;
		const result = new Promise((resolve) => {
			const timer = setTimeout(
				() =>
					finish(
						accepted
							? { status: "pending", text: "已提交，尚未收到游戏回执。请核对实况后再操作。" }
							: { status: "unknown", text: "未能确认提交结果，请核对实况。" },
					),
				config.receiptMs,
			);
			function finish(value) {
				clearTimeout(timer);
				pending.delete(id);
				resolve(value);
			}
			pending.set(id, { finish, action });
		});
		append("command", `${action} · 正在提交`);
		try {
			const ack = await post({
				expression: wrap(expression, id),
				...(sharded ? { shard: target.shard } : {}),
			});
			if (!ack?.ok) throw Error("游戏未接受提交");
			accepted = true;
		} catch {
			pending.get(id)?.finish({ status: "unknown", text: "未能确认提交结果，请核对实况。" });
			append("error", `${action} · 未能确认提交结果`);
		}
		return result;
	}
	function start() {
		if (closed) return;
		lastEvent = Date.now();
		const path = `/socket/${Math.floor(Math.random() * 1000)}/${randomId(6)}/websocket`;
		const socket = ws = connect(target.base.replace(/^http/, "ws") + path);
let incoming = Promise.resolve();
socket.addEventListener("open", () => {
 if (socket===ws && !closed) send("auth " + target.token);
});
socket.addEventListener("message", ({data}) => {
 lastEvent=Date.now();
 // 压缩帧在浏览器中异步解压，保持同一连接内的差量顺序。
 incoming=incoming.then(async()=>{
 if (closed || ws!==socket || socket.readyState!==1) return;
 const messages=await decode(data);
 if (closed || ws!==socket || socket.readyState!==1) return;
 for(const msg of messages) receive(msg);
 }).catch(()=>terminate(socket));
});
socket.addEventListener("error", () => terminate(socket));
socket.addEventListener("close", () => {
 if(ws!==socket) return;
			clearInterval(watch);
			online = false;
			frames.clear();
			summaries.clear();
			vitals = undefined;
			if (!closed) {
				append("system", "连接中断，等待重连");
				retry = setTimeout(start, config.socketRetryMs);
			}
		});
		watch = setInterval(() => {
			reconcileRooms();
			if (Date.now() - lastEvent > config.socketTimeoutMs) terminate(ws);
		}, config.socketRetryMs);
	}
	start();
	return {
		setRooms,
		watchRooms,
		watching(name) {
			if (closed) return false;
			for (const v of interests.values())
				if (v.until > Date.now() && v.rooms.includes(name)) return true;
			return false;
		},
		points(name) {
			const frame = summaries.get(name);
			if (frame && Date.now() - frame.at <= config.socketTimeoutMs) return frame.points;
		},
		room,
		flags,
		execute,
		logs,
		state: () => ({
			online,
			vitals: vitals && Date.now() - vitals.at <= config.socketTimeoutMs ? vitals : undefined,
		}),
		close() {
			closed = true;
			clearTimeout(retry);
			clearInterval(watch);
			terminate(ws);
			for (const e of pending.values())
				e.finish({ status: "unknown", text: "连接已更换，请核实结果。" });
		},
	};
}
