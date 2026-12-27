import settings from "./config.json" with { type: "json" };
import {
	$,
	esc,
	num,
	pair,
	time,
	pos,
	stock,
	on,
	label,
	table,
	facts,
	command,
	actions,
	roomLink,
	panel,
	update,
	requestJson,
} from "./ui.js";

const pairs = (obj) =>
	Object.entries(obj ?? {})
		.map(([k, v]) => `${k} ${num(v, 2)}`)
		.join(" · ") || "—";
const money = (v) => num(v, 4);
const facilities = (d, kinds) =>
	table(
		["房间", "设施", "坐标", "库存", "容量", "冷却"],
		d.rooms.flatMap((r) =>
			(r.facilities ?? [])
				.filter((f) => !kinds || kinds.includes(f.type))
				.map((f) => [
					roomLink(r.name),
					esc(label(f.type)),
					pos(f),
					esc(stock(f.store)),
					num(f.capacity),
					num(f.cooldown),
				]),
		),
		"暂未建造相关设施",
	);
const joined = (arr) => esc(arr?.join("、") || "—");
export function logistics(d) {
	const rooms = d.rooms;
	return (
		panel(
			"房间收支 · EMA / tick",
			table(
				["房间", "产出", "交付", "消耗", "预留", "缺口", "孵化池", "仓库", "终端"],
				rooms.map((r) => [
					roomLink(r.name),
					num(r.produced, 2),
					num(r.delivered, 2),
					num(r.consumed, 2),
					num(r.reserved),
					r.hunger?.kind ? `${esc(r.hunger.kind)} · ${num(r.hunger.deficit)}` : "—",
					pair(r.spawnEnergy, r.energyCapacity),
					num(r.storage),
					num(r.terminal),
				]),
			),
			actions([
				["Nexus.economy", "经济诊断"],
				["resource.transport.task", "房内转运"],
			]),
		) +
		panel(
			"供给调度",
			facts([
				["搬运倍率", num(d.diagnosis?.carrierMultiplier, 2)],
				["升级体增量", num(d.diagnosis?.upgraderBonus, 2)],
				["配额下限修正", num(d.diagnosis?.quotaFloorBias, 2)],
				["上次诊断 tick", num(d.diagnosis?.updatedAt)],
			]),
		) +
		panel(
			"资源分布 · 设施与单位携带",
			table(
				["房间", "资源", "库存", "需求线", "供应线", "操作"],
				rooms.flatMap((r) =>
					Array.from(
						new Set([...Object.keys(r.store ?? {}), ...(r.limits ?? []).map((i) => i.res)]),
					).map((res) => {
						const li = r.limits?.find((i) => i.res === res);
						return [
							roomLink(r.name),
							esc(res),
							num(r.store[res] ?? 0),
							num(li?.target),
							num(li?.source),
							command("resource.manage.set", "供需阈值", { room: r.name, res }),
						];
					}),
				),
			),
			actions([
				["info.res", "全局库存"],
				["resource.manage.show.all", "供需表"],
			]),
		) +
		panel(
			"设施明细",
			facilities(d),
			actions([
				["terminal.show", "终端库存"],
				["terminal.send", "立即发送"],
			]),
		) +
		panel(
			"待发送资源",
			table(
				["目标房间", "资源", "数量"],
				(d.sends ?? []).map((i) => [esc(i.targetRoom), esc(i.resourceType), num(i.amount)]),
			),
			command("room.send", "创建发送任务"),
		)
	);
}
export function industry(d) {
	const rows = d.rooms.flatMap((r) =>
		["lab", "factory", "powerSpawn"].map((k) => {
			const count = r.structures?.[k],
				level = settings.structureRcl[k],
				i = r.industry ?? {};
			const state = count ? `${count} 座` : r.rcl < level ? `RCL ${level} 开放` : "未建造";
			const product =
				k === "lab"
					? [i.labAtype, i.labBtype].filter(Boolean).join(" + ")
					: k === "factory"
						? i.factoryProduct
						: i.powerSpawnMode;
			return [
				roomLink(r.name),
				label(k),
				state,
				on(i[k]),
				esc(product || "—"),
				num(i[k + "Amount"]),
				esc(pairs({ lab: r.autoLab, factory: r.autoFactory, powerSpawn: r.autoPower }[k])),
				command(k === "powerSpawn" ? "power.auto.set" : k + ".auto.set", "自动配置", {
					room: r.name,
				}),
			];
		}),
	);
	const sp = d.spawn;
	const waiting = Object.keys(sp?.pending ?? {});
	const roles = new Set([
		...Object.keys(sp?.queue ?? {}),
		...waiting,
		...Object.keys(sp?.wait ?? {}),
	]);
	return (
		panel(
			"生产链",
			table(
				["房间", "设施", "状态", "开关", "原料 / 产物 / 模式", "限额", "自动配置", "操作"],
				rows,
			),
			actions([
				["info.craft", "合成分析"],
				["lab.set", "实验室排产"],
				["factory.set", "工厂排产"],
			]),
		) +
		panel("设施库存", facilities(d, ["lab", "factory", "powerSpawn"])) +
		panel(
			"强化预订",
			table(
				["矿物", "预订量"],
				(d.boosts ?? []).map((b) => [esc(b.mineral), num(b.totalAmount)]),
			) +
				table(
					["房间", "强化资源", "模式"],
					d.rooms.flatMap((r) =>
						(r.boostLabs ?? []).map((b) => [roomLink(r.name), esc(b.mineral), esc(b.mode)]),
					),
					"暂无强化实验室",
				),
			actions([
				["lab.setboost", "配置强化"],
				["lab.addboost", "添加资源"],
			]),
		) +
		panel(
			"孵化调度 · 全局",
			facts([
				["待孵请求（单）", num(sp?.queued)],
				["孵化中（只）", num(d.rooms.reduce((n, r) => n + r.spawning, 0))],
				["调度前峰值（单）", num(sp?.queueDepthPeak)],
				["窗口起点 / 采样 tick", pair(sp?.tick, sp?.queueTick)],
				["累计拦截（次）", pairs(sp?.denied)],
			]) +
				`<p class="hint">待孵按本次调度后剩余请求计，同一请求可能多次被拦截。孵化池送能由现有单位执行。</p>` +
				table(
					["角色", "待孵（单）", "连续等待（tick）", "等待移动均值（tick）"],
					[...roles].map((k) => [
						esc(k),
						num(sp.queue ? (sp.queue[k] ?? 0) : undefined),
						num((sp.queueTick ?? d.tick) - sp.pending?.[k]),
						num(sp.wait?.[k], 2),
					]),
				),
			command("spawn.unit", "孵化单位"),
		)
	);
}
export function remote(d) {
	return (
		panel(
			"外矿状态机",
			table(
				["母房", "目标", "状态", "手动", "估计净收", "实测净收", "路径长度", "原因", "操作"],
				(d.remotes ?? []).map((r) => [
					roomLink(r.home),
					esc(r.room),
					esc(r.state),
					esc(r.manual ?? "自动"),
					num(r.net, 2),
					num(r.measured, 2),
					joined(r.paths),
					esc(r.reason),
					["pin", "ban", "clear"]
						.map((k, i) =>
							command("Nexus.remote." + k, ["钉选", "禁用", "解除"][i], {
								target: r.room,
								home: r.home,
							}),
						)
						.join(" "),
				]),
				"尚无登记目标",
			),
			actions([
				["Nexus.remote.pin", "钉选目标"],
				["Nexus.remote.ban", "禁用目标"],
				["Nexus.remote.list", "查看外矿"],
			]),
		) +
		panel(
			"本房道路与蓝图",
			table(
				["房间", "已建道路", "主干已建 / 规划", "规划外道路", "终局规划", "扩展已建 / 规划"],
				d.rooms.map((r) => [
					roomLink(r.name),
					num(r.roads),
					pair(r.trunkBuilt, r.trunk),
					num(r.offRoad),
					num(r.plannedRoads),
					pair(r.extensions, r.plannedExtensions),
				]),
			),
		) +
		panel(
			"外矿路线",
			table(
				["母房", "目标", "状态", "路径长度", "校验 tick"],
				d.rooms.flatMap((r) =>
					(r.routes ?? []).map((i) => [
						roomLink(r.name),
						esc(i.target),
						esc(i.status ?? "—"),
						joined(i.lengths),
						num(i.lastCheck),
					]),
				),
			),
			actions([
				["road.health", "道路健康"],
				["road.recalc", "重算路线"],
			]),
		) +
		panel(
			"采矿登记",
			table(
				["母房", "能量矿", "中央区", "公路"],
				d.rooms.map((r) => [
					roomLink(r.name),
					joined(r.mines?.energy),
					joined(r.mines?.centerRoom),
					joined(r.mines?.highway),
				]),
			),
			actions([
				["mine.list", "登记列表"],
				["mine.auto", "公路矿开关"],
			]),
		)
	);
}
export function combat(d) {
	const a = d.defense ?? {};
	return (
		panel(
			"战略与防务",
			facts([
				["战略姿态", d.posture],
				["切换次数", num(d.transitionCount)],
				["上次决策", d.strategy?.reason],
				["战争标志", on(d.war)],
				["威胁窗口", num(a.threatWindows)],
				["己方损失", num(a.unitsLost)],
				["估计击杀", num(a.hostilesKilled)],
				["塔耗能 EMA", num(a.towerEnergyEma, 2)],
				["安全模式启动", num(a.safeModeActivations)],
			]) +
				table(
					["房间", "非己方单位", "威胁分 / 峰值", "类别", "塔 / 能量", "安全模式剩余", "防御档"],
					d.rooms.map((r) => [
						roomLink(r.name),
						num(r.hostiles),
						pair(r.threat?.score, r.threat?.peakScore),
						esc(r.threat?.category ?? "—"),
						pair(
							r.structures?.tower ?? 0,
							r.facilities
								?.filter((o) => o.type === "tower")
								.reduce((s, o) => s + (o.store?.energy ?? 0), 0),
						),
						num(r.safeMode),
						num(r.defendMode),
					]),
				),
			actions([
				["Nexus.defense", "防御诊断"],
				["room.defendmode", "防御模式"],
				["whitelist.show", "白名单"],
			]),
		) +
		panel(
			"编队",
			table(
				["房间", "编号", "类型", "任务", "成员"],
				(d.squads ?? []).map((s) => [
					esc(s.roomName),
					esc(s.id),
					esc(s.kind),
					esc(s.taskKind),
					joined(s.members),
				]),
			),
			actions([
				["Nexus.cluster", "编队概览"],
				["Nexus.squadBenefit", "协同收益"],
			]),
		) +
		panel(
			"扩张计划",
			table(
				["编号", "起点", "目标", "需求", "状态", "操作"],
				(d.expansion ?? []).map((p) => [
					esc(p.id),
					esc(p.homeRoom),
					esc(p.targetRoom),
					esc(pairs(p.desired)),
					esc(p.status),
					command(
						p.status === "running" ? "expand.pause" : "expand.resume",
						p.status === "running" ? "暂停" : "继续",
						{ plan: p.id },
					),
				]),
			),
			actions([
				["expand.set", "新建计划"],
				["expand.list", "列出计划"],
			]),
		)
	);
}
export function flag(d) {
	return (
		panel(
			d.flagsFromRooms ? "在用旗帜 · 仅已订阅房间" : "在用旗帜",
			table(
				["名称", "房间", "坐标", "主色 / 副色", "操作"],
				(d.flags ?? []).map((f) => [
					esc(f.name),
					d.rooms.some((r) => r.name === f.room) ? roomLink(f.room) : esc(f.room),
					pos(f),
					pair(f.color, f.secondary),
					["move", "color", "remove"]
						.map((k, i) =>
							command("flag." + k, ["移动", "改色", "移除"][i], { ...f, flag: f.name }),
						)
						.join(" "),
				]),
				d.flags ? "当前范围内没有旗帜" : "暂无旗帜数据",
			),
			actions([
				["flag.list", "手动查询全部旗帜"],
				["flag.create", "放置旗帜"],
			]),
		) +
		panel(
			"从地图选点",
			`<p class="hint">打开房间，点击目标格，再选择「在此插旗」。</p><div class="tools">${d.rooms.map((r) => roomLink(r.name)).join("")}</div>`,
		) +
		panel(
			"常用旗名",
			`<div class="preset-grid">${Object.entries(settings.flagPresets)
				.map(([key, v]) => command("flag.create", `${v} · ${key}`, { flag: key }))
				.join("")}</div>`,
		) +
		panel(
			"游戏色号",
			`<div class="map-key">${settings.flagColors
				.slice(1)
				.map((c, i) => `<span><i style="background:${c}"></i>${i + 1}</span>`)
				.join("")}</div>`,
		)
	);
}
export function market(el, getData, interval) {
	let selected = "energy",
		timer,
		closed = false,
		seq = 0;
	el.innerHTML = `<div class="tools market-tools"><label>资源 <select id="market-resource"><option>energy</option></select></label><span id="market-info" class="hint">获取市场行情…</span></div><div id="market-table"></div>`;
	const select = $("#market-resource", el);
	const orders = (list, msg, own = false) =>
		table(
			["方向", "资源", "房间", "单价", "可成交", "剩余量", "订单号", ""],
			(list ?? []).map((o) => [
				o.type === "buy" ? "求购" : "出售",
				esc(o.resourceType),
				esc(o.roomName ?? "—"),
				money(o.price),
				num(o.amount),
				num(o.remainingAmount),
				esc(o.id),
				o.active ? (own ? "已启用" : command("market.deal", "成交", { order: o.id })) : "未启用",
			]),
			msg,
		);
	async function refresh() {
		clearTimeout(timer);
		const id = ++seq;
		try {
			const d = getData(),
				v = await requestJson("/api/market?resource=" + encodeURIComponent(selected));
			if (closed || id !== seq) return;
			if (!v.index) {
				$("#market-info", el).textContent = "市场接口无数据";
				return;
			}
			const index = v.index.list.slice().sort((a, b) => a.id.localeCompare(b.id));
			if (!index.some((i) => i.id === selected) && index.length) {
				selected = index[0].id;
				return void refresh();
			}
			select.innerHTML = index
				.map((i) => `<option value="${esc(i.id)}">${esc(i.id)} · ${num(i.count)}</option>`)
				.join("");
			select.value = selected;
			$("#market-info", el).textContent = `${index.length} 种资源 · 行情更新 ${time(v.orders?.at)}`;
			const list = v.orders?.list ?? [],
				buys = list.filter((o) => o.type === "buy").sort((a, b) => b.price - a.price),
				sells = list.filter((o) => o.type === "sell").sort((a, b) => a.price - b.price);
			update(
				$("#market-table", el),
				panel(
					"市场行情",
					facts([
						["信用点", money(d.credits)],
						["最高买价", money(buys[0]?.price)],
						["最低卖价", money(sells[0]?.price)],
						["买单 / 卖单", pair(buys.length, sells.length)],
					]) + orders([...buys, ...sells], v.orders ? "没有报价" : "行情暂不可用"),
					`<div class="tools">${command("market.buy", "挂买单", { res: selected })}${command("market.sell", "挂卖单", { res: selected })}</div>`,
				) +
					panel("我的订单", orders(v.own?.list, v.own ? "尚无挂单" : "订单接口不可用", true)) +
					panel(
						"资源行情总表",
						table(
							["资源", "订单数", "买单数", "卖单数"],
							index.map((i) => [
								`<button class="link" data-resource="${esc(i.id)}">${esc(i.id)}</button>`,
								num(i.count),
								num(i.buying),
								num(i.selling),
							]),
						),
					) +
					panel(
						"自动交易",
						table(
							["房间", "方向", "资源", "阈值", "价格限制"],
							d.rooms.flatMap((r) =>
								(r.autoMarket ?? []).map((i) => [
									roomLink(r.name),
									esc(i.orderType),
									esc(i.resourceType),
									num(i.amount),
									money(i.price),
								]),
							),
						),
						actions([
							["market.auto.buy", "自动买入"],
							["market.auto.sell", "自动出售"],
							["market.auto.status", "运行状态"],
						]),
					),
			);
			for (const button of el.querySelectorAll("[data-resource]")) {
				button.addEventListener("click", () => {
					selected = button.dataset.resource;
					select.scrollIntoView({ block: "center" });
					void refresh();
				});
			}
		} catch (e) {
			if (!closed) $("#market-info", el).textContent = e.message;
		} finally {
			if (!closed && id === seq) timer = setTimeout(refresh, interval);
		}
	}
	select.addEventListener("change", () => {
		selected = select.value;
		void refresh();
	});
	void refresh();
	return {
		refresh,
		close() {
			closed = true;
			clearTimeout(timer);
		},
	};
}
export function diagnostics(d, c) {
	return (
		panel(
			"浏览器与运行时",
			facts([
				["服务器", c.server],
				["账号", c.account],
				["分片", c.shard],
				["实时流", c.stream ? "已连接" : "未连接"],
				["快照时间", time(d.generatedAt)],
				["采样周期", c.refreshMs / 1000 + " 秒"],
				["CPU 用量 / 额度", `${num(d.cpu?.used, 2)} / ${num(d.cpu?.limit)}`],
				["Bucket", num(d.cpu?.bucket)],
				["Memory 字节", num(d.memory)],
				["Schema", num(d.schema)],
				["Pixel", on(d.pixel)],
				["新房接管", d.autoStart?.mode ?? "未配置"],
			]),
		) +
		panel(
			"模块遥测 · Memory" + (d.telemetryTick != null ? ` @${d.telemetryTick}` : ""),
			table(
				["模块", "上次 CPU", "累计执行（次）", "累计跳过（次）", "累计错误（次）"],
				(d.modules ?? [])
					.slice()
					.sort((a, b) => b.cpuLast - a.cpuLast)
					.map((m) => [esc(m.name), num(m.cpuLast, 3), num(m.runs), num(m.skips), num(m.errors)]),
				"Memory 中暂无有效的模块快照。自动刷新不会发送控制台命令。",
			),
			actions([
				["Nexus.metrics", "手动查询遥测"],
				["diag.invariant", "运行检查"],
			]),
		)
	);
}
