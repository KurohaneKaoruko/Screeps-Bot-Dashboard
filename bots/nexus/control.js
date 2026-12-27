import { browserConnections } from "./connections.js";
import { commands, groups, types, frequent } from "./catalog.js";
import { compileCommand } from "./commands.js";
import { $, esc, time, post, requestJson, empty, panel, command } from "./ui.js";

const kinds = { query: "查询", write: "操作", danger: "高影响" };
function options(arr, current) {
	return arr
		.map(
			(item) =>
				`<option value="${esc(item)}" ${String(current) === item ? "selected" : ""}>${esc(item === "true" ? "开启" : item === "false" ? "关闭" : item)}</option>`,
		)
		.join("");
}
function commandField(f, initial) {
	const [title, type, hint] = types[f.key],
		req = f.optional ? "" : "required",
		key = f.key;
	const opt = type === "choice" ? hint : null;
	const attrs = `name="${key}" ${req}`;
	const input = opt
		? `<select ${attrs}><option value="">请选择</option>${options(opt, initial)}</select>`
		: `<input ${attrs} value="${esc(initial)}" ${type === "room" ? 'list="room-options"' : key === "unit" ? 'list="unit-options"' : ""} placeholder="${esc(hint ?? (type === "coord" ? "0–49" : key))}" autocomplete="off">`;
	return `<label><span>${esc(title)} <small>${key}${f.optional ? " · 可选" : " *"}</small></span>${input}</label>`;
}
export function controls(state, refresh, toast) {
	const dlg = $("#command-dialog");
	let action,
		context,
		submitting = false;
	function open(id, fields = {}) {
		if (submitting || !state.config) return;
		const c = commands.find((i) => i.id === id);
		if (!c) return;
		context = state.config;
		action = c;
		const rooms = state.data?.rooms?.map((r) => r.name) ?? [],
			home = rooms.length === 1 ? rooms[0] : "";
		const preset = { room: home, home, origin: home, ...fields };
		dlg.innerHTML = `<button class="icon-button close" aria-label="关闭">×</button><div class="panel-kicker">${esc(groups[c.group])} / ${kinds[c.kind]}</div><h2>${esc(c.label)}</h2><p>${esc(c.note || "请核对指令和目标账号。")}</p>
  <form class="control-form" id="command-form"><div class="fields">${c.fields.map((f) => commandField(f, preset[f.key])).join("")}</div><datalist id="room-options">${options(rooms)}</datalist>
  <div class="tools"><code>${esc(c.id)}</code><button type="button" class="link" id="copy">复制指令</button></div><textarea readonly rows="3" aria-label="指令预览" id="expression"></textarea>
  <div class="hint" id="form-status" role="status"></div><div class="tools"><span id="cmd-target"></span><button class="primary-button ${c.kind === "danger" ? "danger-button" : ""}" type="submit" id="execute"></button></div></form>`;
		$(".close", dlg).addEventListener("click", () => dlg.close());
		const form = $("#command-form");
		function preview() {
			const values = Object.fromEntries(new FormData(form));
			try {
				$("#expression").value = compileCommand(id, values);
				$("#form-status").textContent = "";
				return values;
			} catch (err) {
				$("#expression").value = "";
				$("#form-status").textContent = err.message;
				return null;
			}
		}
		form.addEventListener("input", preview);
		preview();
		$("#copy").addEventListener("click", async () => {
			const field = $("#expression");
			if (!field.value) return;
			field.select();
			try {
				if (navigator.clipboard) await navigator.clipboard.writeText(field.value);
				else if (!document.execCommand("copy")) throw Error();
				$("#form-status").textContent = "已复制";
			} catch {
				$("#form-status").textContent = "已选中指令，请手动复制。";
			}
		});
		form.addEventListener("submit", async (e) => {
			e.preventDefault();
			if (submitting) return;
			if (!state.config.canControl) return;
			const values = preview();
			if (!values) return;
			if (
				c.kind !== "query" &&
				!window.confirm(
					`${kinds[c.kind]} · ${context.account} @ ${context.server} / ${context.shard}\n${$("#expression").value}\n确认执行？`,
				)
			)
				return;
			submitting = true;
			const output = $("#form-status");
			output.textContent = "正在提交，等待游戏回执…";
			sync();
			try {
				const { account, server, shard, connectionId } = context;
				const result = await post("control", { action: id, values, account, server, shard, connectionId });
				const text = {
					returned: "已回执",
					error: "游戏返回错误",
					demo: "演示",
					pending: "已提交 · 未确认",
					unknown: "未确认",
				}[result.status];
				output.textContent = `${text}${result.tick ? " @ " + result.tick : ""} · ${result.text}`;
				output.classList.toggle("bad", result.status === "error");
				if (!dlg.open) toast(text + " · " + id);
			} catch (err) {
				output.textContent = err.message;
			} finally {
				submitting = false;
				sync();
				void refresh();
			}
		});
		dlg.showModal();
		sync();
	}
	function sync() {
		const c = state.config;
		if (!c) return;
		if (action && dlg.open) {
			$("#cmd-target").textContent =
				`${context.account} / ${context.shard} · ${c.canControl ? "管理" : "只读"}`;
			$("#execute").textContent = submitting
				? "等待回执…"
				: c.canControl
					? action.kind === "query"
						? "执行查询"
						: "确认指令"
					: "只读模式";
			$("#execute").disabled = submitting || !c.canControl;
		}
	}
	document.addEventListener("click", (e) => {
		const b = e.target.closest("[data-command]");
		if (b) open(b.dataset.command, JSON.parse(b.dataset.fields || "{}"));
	});
	return { sync, open };
}
export function catalog(el, group) {
	el.innerHTML = `<div class="tools command-filters"><input type="search" id="command-search" placeholder="搜索指令或用途…" aria-label="搜索指令"><select id="group" aria-label="分组"><option value="">全部分组</option>${Object.entries(
		groups,
	)
		.map(([k, v]) => `<option value="${k}" ${k === group ? "selected" : ""}>${v}</option>`)
		.join(
			"",
		)}</select><select id="kind" aria-label="操作类型"><option value="">全部类型</option>${Object.entries(
		kinds,
	)
		.map(([k, v]) => `<option value="${k}">${v}</option>`)
		.join("")}</select><span id="command-count"></span></div><div id="command-cards"></div>`;
	function render() {
		const q = $("#command-search").value.trim().toLowerCase(),
			g = $("#group").value,
			k = $("#kind").value;
		const matches = commands.filter(
			(c) =>
				(!g || g === c.group) &&
				(!k || k === c.kind) &&
				[c.id, c.label, groups[c.group], c.note].join(" ").toLowerCase().includes(q),
		);
		$("#command-count").textContent = `${matches.length} / ${commands.length} 条`;
		const grid = (items) =>
			`<div class="command-grid">${items.map((c) => `<button class="cmd" data-command="${esc(c.id)}"><span><strong>${esc(c.label)}</strong><small class="${c.kind}">${kinds[c.kind]}</small></span><code>${esc(c.id)}</code></button>`).join("")}</div>`;
		const top =
			!q && !g && !k
				? panel("常用操作", grid(frequent.map((id) => commands.find((c) => c.id === id))))
				: "";
		$("#command-cards").innerHTML =
			top +
			Object.entries(groups)
				.map(([key, title]) => {
					const a = matches.filter((c) => key === c.group);
					return a.length ? panel(title, grid(a), `<small>${a.length} 条</small>`) : "";
				})
				.join("") +
			(!matches.length ? empty("没有匹配的指令") : "");
	}
	$(".command-filters", el).addEventListener("input", render);
	render();
}

export function consoleView(el, config) {
	if (!config.canControl) {
		el.innerHTML = panel("游戏控制台", empty("只读模式下不提供日志和指令。"));
		return;
	}
	el.innerHTML =
		panel(
			"实时日志",
			`<div class="tools"><input id="log-search" type="search" placeholder="筛选日志…"><select id="log-kind" aria-label="日志类型"><option value="">全部类型</option><option value="log">游戏日志</option><option value="command">提交</option><option value="result">回执</option><option value="error">错误</option></select><button id="pause-log" class="secondary-button">暂停滚动</button><button id="clear-log" class="secondary-button">清屏</button><span id="log-state"></span></div><div id="log-output" role="log"></div>`,
			`<a class="link" href="#/operations">全部指令 →</a>`,
		) +
		panel(
			"快捷查询",
			`<div class="tools">${frequent
				.map((id) => commands.find((c) => c.id === id))
				.filter((c) => c.kind === "query")
				.map((c) => command(c.id, c.label))
				.join("")}</div>`,
		);
	let timer,
		closed = false,
		paused = false,
		since = 0,
		lines = [];
	const box = $("#log-output", el);
	function draw() {
		const q = $("#log-search", el).value.toLowerCase(),
			type = $("#log-kind", el).value;
		const items = lines.filter(
			(l) => l.at > since && (!type || l.kind === type) && l.text.toLowerCase().includes(q),
		);
		box.innerHTML =
			items
				.map(
					(l) =>
						`<div class="${l.kind}"><small>${time(l.at)} · ${esc(l.kind)}</small> ${esc(l.text)}</div>`,
				)
				.join("") || empty("等待新日志");
		if (!paused) box.scrollTop = box.scrollHeight;
	}
	$("#log-search", el).addEventListener("input", draw);
	$("#log-kind", el).addEventListener("change", draw);
	$("#pause-log", el).addEventListener("click", (e) => {
		paused = !paused;
		e.target.textContent = paused ? "继续滚动" : "暂停滚动";
		if (!paused) draw();
	});
	$("#clear-log", el).addEventListener("click", () => {
		since = lines.at(-1)?.at ?? 0;
		draw();
	});
	async function read() {
		if (closed) return;
		try {
			const r = await requestJson("/api/console");
			if (closed) return;
			lines = r.lines;
			$("#log-state", el).textContent = r.online ? "已连接" : "等待重连";
			if (!paused) draw();
		} catch (e) {
			if (!closed) {
				box.textContent = e.message;
				lines = [];
			}
		} finally {
			if (!closed) timer = setTimeout(read, config.consoleRefreshMs);
		}
	}
	void read();
	return {
		close() {
			closed = true;
			clearTimeout(timer);
			el.innerHTML = "";
		},
	};
}
export function settingsView(el, c, refresh, toast) {
	return browserConnections(el, c, refresh, toast);
}
