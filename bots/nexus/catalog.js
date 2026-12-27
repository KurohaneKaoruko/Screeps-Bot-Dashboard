// 表单、指令预览和提交共用相同的方法列表与参数顺序。
export const groups = {
	nexus: "自动策略",
	room: "房间管理",
	layout: "布局与建造",
	spawn: "孵化调度",
	resource: "资源与物流",
	industry: "生产与合成",
	market: "市场交易",
	remote: "外矿与道路",
	combat: "作战与扩张",
	flag: "旗帜工作台",
	diag: "运行诊断",
	system: "系统与通信",
	help: "帮助文档",
};
export const types = {
	room: ["房间", "room"],
	home: ["母房", "room"],
	target: ["目标房间", "room"],
	rooms: ["房间列表", "rooms", "逗号分隔，如 W2N3,W3N2"],
	dest: ["目标房间", "shardRoom", "W2N3 或 shard3/W2N3"],
	origin: ["起始房间", "shardRoom"],
	mode: ["运行模式", "choice", ["main", "rush", "high", "low", "mini", "stop"]],
	autoMode: ["托管模式", "choice", ["main", "rush", "high", "low", "mini"]],
	layout: ["布局", "choice", ["auto", "mini", "race"]],
	autoLayout: ["托管布局", "choice", ["auto", "mini"]],
	enable: ["状态", "choice", ["true", "false"]],
	operate: ["操作", "choice", ["1", "0"]],
	defense: ["防御模式", "choice", ["0", "1", "2", "3"]],
	x: ["X 坐标", "coord"],
	y: ["Y 坐标", "coord"],
	hits: ["耐久上限或比例", "decimal"],
	structure: ["建筑类型", "word", "extension / road / tower"],
	text: ["内容", "text"],
	sign: ["签名", "text"],
	flag: ["旗帜名", "text"],
	color: ["主色编号", "color", "1–10"],
	secondary: ["副色编号", "color", "1–10"],
	id: ["编号", "text"],
	name: ["名称", "text"],
	unit: ["单位角色", "word", "harvester / worker / carrier"],
	creep: ["单位名称", "text"],
	memory: ["单位记忆", "object", '{"targetRoom":"W2N3"}'],
	body: ["体型", "body", "m3w5c1"],
	num: ["数量", "count"],
	res: ["资源", "word", "energy / H / U"],
	product: ["产物", "word", "OH / battery"],
	amount: ["数量", "positive"],
	quota: ["数量上限", "natural", "0 表示不限"],
	energy: ["能量阈值", "natural"],
	power: ["Power 阈值", "natural"],
	source: ["来源", "choice", ["storage", "terminal", "factory"]],
	sink: ["目的地", "choice", ["terminal", "storage", "factory"]],
	thresholds: ["供需阈值", "thresholds", '{"source":50000,"target":10000}'],
	filter: ["筛选条件", "text", "lab / factory / T1 / 资源名"],
	price: ["单价限制", "decimal"],
	length: ["条数", "positive"],
	order: ["订单编号", "word"],
	side: ["订单类型", "choice", ["buy", "sell"]],
	sideAuto: ["订单类型", "choice", ["buy", "sell", "dealbuy", "dealsell"]],
	strategy: ["成交方式", "choice", ["create", "deal"]],
	type: ["采集类型", "choice", ["power", "deposit"]],
	pattern: ["范围", "pattern", "+ 或邻房半径"],
	boost: ["强化等级", "choice", ["0", "1", "2"]],
	pr: ["远程数量", "natural"],
	plan: ["计划编号或目标房间", "text"],
	desired: ["编队需求", "desired", '{"claimer":1,"builder":1}'],
	ttl: ["存活时间", "positive"],
	botMode: ["全局模式", "choice", ["auto", "default"]],
	pool: ["任务池", "choice", ["spawn"]],
	phase: ["阶段", "choice", ["start", "tick", "end"]],
	delay: ["延迟 tick", "natural"],
	every: ["间隔", "positive"],
	offset: ["偏移", "natural"],
	tick: ["游戏 tick", "natural"],
	options: ["条件", "object", '{"every":10}'],
	used: ["已用 CPU", "decimal"],
	msg: ["消息", "text"],
	args: ["附加参数", "array", '[1,"消息"]'],
};
export const commands = [];
function add(group, id, label, params = "", kind = "write", note = "") {
	const fields = params
		.split(" ")
		.filter(Boolean)
		.map((f) => ({ key: f.replace("?", ""), optional: f.endsWith("?") }));
	commands.push({ group, id, label, fields, kind, note });
}
const query = (group, id, label, params = "", note = "") =>
	add(group, id, label, params, "query", note);
for (const [key, title] of Object.entries({
	modes: "实际运行模式",
	economy: "经济诊断",
	strategy: "战略决策",
	defense: "防务摘要",
	cluster: "编队概况",
	squadBenefit: "协同收益",
	remotes: "外矿状态",
	metrics: "模块耗时与错误",
	modules: "启用模块",
}))
	query("nexus", "Nexus." + key, title);
for (const [key, title] of Object.entries({
	pin: "钉选外矿",
	ban: "禁用外矿",
	clear: "交回自动评估",
}))
	add(
		"nexus",
		"Nexus.remote." + key,
		title,
		"target home?",
		"write",
		"目标房在前，母房在后；由外矿规划器下一轮处理。",
	);
query("nexus", "Nexus.remote.list", "列出母房外矿", "home?");
add("room", "room.mode", "切换房间模式", "room mode", "write", "stop 暂停房间；恢复时选择活动档。");
add("room", "room.start", "启动托管", "room? layout?");
add("room", "start", "快捷启动", "room? layout?");
add("room", "room.auto", "新房自动接管", "enable autoMode? autoLayout?");
add("room", "room.add", "加入托管列表", "room? layout? x? y?");
add(
	"room",
	"room.remove",
	"删除托管及房间记忆",
	"room",
	"danger",
	"清空该房间的相关记忆。高等级房间还需要确认旗。",
);
query("room", "room.list", "查看托管列表");
query("room", "info.room", "房间工作状态", "room?");
add("room", "room.setcenter", "设置中心", "room? x? y?");
add("room", "room.sign", "控制器签名", "room? sign");
add("room", "room.defendmode", "设置防御模式", "room defense");
add("room", "room.setram", "设置维修上限", "room hits");
add("room", "room.jump", "迁移单位归属", "origin dest", "danger");
add("layout", "layout.auto", "自动建造开关", "room enable");
add(
	"layout",
	"layout.set",
	"指定布局",
	"room layout? x? y?",
	"write",
	"留空布局类型会清除布局设置。",
);
add(
	"layout",
	"layout.build",
	"生成或重建布局",
	"room? layout?",
	"danger",
	"指定类型将覆盖已有布局。",
);
add("layout", "layout.site", "按蓝图放置工地", "room? structure?");
add("layout", "layout.remove", "删除房间蓝图", "room", "danger");
add("layout", "layout.visual", "绘制蓝图", "room? layout?");
add("layout", "layout.save", "保存现有建筑", "room structure?", "danger");
query("layout", "layout.ramhits", "查看城墙耐久", "room");
for (const [key, title] of Object.entries({
	rampart: "护墙",
	wall: "城墙",
	ramwall: "墙与护墙",
	ramarea: "区域护墙",
}))
	add(
		"layout",
		"layout." + key,
		"旗帜编辑" + title,
		"room operate",
		"write",
		"1 添加，0 删除；需先放置对应布局旗。",
	);
add("spawn", "spawn.unit", "按角色孵化", "room unit memory? num?");
add("spawn", "spawn.creep", "自定义体型孵化", "room body unit memory?");
add("spawn", "spawn.sign", "派侦察体签名", "room target sign");
add("spawn", "spawn.stomp", "派侦察体清理敌方工地", "room target num?", "danger");
query("resource", "info.res", "全局库存");
query("resource", "info.roomres", "房间仓容");
query("resource", "terminal.show", "终端库存", "room? res?");
add(
	"resource",
	"terminal.send",
	"立即发送资源",
	"room? target res amount",
	"danger",
	"来源房间留空时从多房调货。",
);
add("resource", "room.send", "创建发送任务", "room target res amount");
add("resource", "resource.manage.set", "设置供需阈值", "room res thresholds");
add("resource", "resource.manage.remove", "移除供需阈值", "room res");
add("resource", "resource.manage.clear", "清空房间供需", "room", "danger");
query("resource", "resource.manage.show.all", "全局供需表");
query("resource", "resource.manage.show.room", "单房供需表", "room");
query("resource", "resource.manage.show.res", "单项资源供需", "res");
add("resource", "resource.transport.task", "房内转运", "room source sink res amount");
query("industry", "info.craft", "分析可合成产物", "filter?");
for (const [key, title] of Object.entries({
	lab: "实验室",
	factory: "工厂",
	power: "Power 处理",
})) {
	add("industry", key + ".open", "开启" + title, "room?", "write", "不选房间将应用于全部房间。");
	add("industry", key + ".stop", "停止" + title, "room?", "write", "不选房间将应用于全部房间。");
	if (key === "power") continue;
	query("industry", "info." + key, title + "工作状态", "room?");
	add("industry", key + ".set", title + "排产", "room product quota?");
	add("industry", key + ".auto.set", title + "自动排产", "room product quota?");
	add("industry", key + ".auto.remove", "移除" + title + "自动任务", "room product");
	query("industry", key + ".auto.list", title + "自动任务", "room?");
}
add("industry", "lab.setboost", "设置强化实验室", "room");
add("industry", "lab.addboost", "添加强化资源", "room res amount?");
add("industry", "lab.removeboost", "取消强化资源", "room res");
query("industry", "power.show", "Power 处理状态", "room");
add("industry", "power.auto.on", "Power 自动模式", "room?");
add("industry", "power.auto.set", "设定 Power 处理阈值", "room? energy power");
add("industry", "power.auto.remove", "移除 Power 自动配置", "room?");
query("market", "market.look", "综合报价", "res side room? length?");
query("market", "market.auto.list", "自动交易列表", "room?");
query("market", "market.auto.status", "自动交易状态", "room");
add("market", "market.auto.remove", "取消自动交易", "room res sideAuto");
add("market", "market.deal", "按订单成交", "order amount? room?", "danger");
for (const [key, title] of Object.entries({ Buy: "买入", Sell: "卖出" })) {
	query("market", "market.look" + key, "查看" + title + "报价", "res room? length?");
	add(
		"market",
		"market." + key.toLowerCase(),
		"挂单" + title,
		"room? res amount price? limit?",
		"danger",
	);
	add("market", "market.deal" + key, "直接" + title, "room res amount length? price?", "danger");
	add(
		"market",
		"market.auto." + key.toLowerCase(),
		"自动" + title,
		"room strategy res amount price?",
		"danger",
	);
	for (const method of ["create", "deal"])
		add(
			"market",
			"market.auto." + method + key,
			(method === "create" ? "自动挂单" : "自动成交") + title,
			"room res amount price?",
			"danger",
		);
}
types.limit = ["最高买价 / 最低卖价", "decimal"];
for (const [key, title, params] of [
	["add", "添加外矿", "home rooms"],
	["adds", "批量登记邻房", "home pattern?"],
	["remove", "移除外矿", "home rooms"],
	["clearRoad", "清除道路记录", "room"],
	["auto", "切换公路矿自动化", "home type"],
	["mapShow", "显示矿区标记", "home?"],
	["mapHide", "隐藏矿区标记", "home?"],
	["power", "登记 Power 矿", "home target num boost? pr?"],
	["deposit", "登记沉积物矿", "home target num"],
	["cancel", "取消采矿任务", "home target type"],
])
	add(
		"remote",
		"mine." + key,
		title,
		params,
		"write",
		"兼容指令。自动能源外矿优先使用 Nexus.remote。",
	);
query("remote", "mine.list", "已登记外矿", "home");
for (const [key, title, params] of [
	["recalc", "重算单条路线", "home target"],
	["recalcAll", "重算全部路线", "home?"],
	["clear", "清除路线", "home target"],
	["clearAll", "清空全部路线", "home"],
	["clearCache", "刷新道路缓存", ""],
	["show", "显示路线", "home target?"],
	["hide", "隐藏路线", "home"],
])
	add("remote", "road." + key, title, params, key.startsWith("clear") ? "danger" : "write");
for (const [key, title] of Object.entries({
	stats: "道路统计",
	validate: "校验路线",
	health: "道路健康",
	help: "道路帮助",
	legend: "道路图例",
}))
	query("remote", "road." + key, title, key === "help" ? "" : "home");
add("combat", "expand.set", "新建扩张计划", "origin dest desired?");
query("combat", "expand.list", "扩张计划列表");
for (const [key, title] of Object.entries({
	pause: "暂停扩张",
	resume: "恢复扩张",
	remove: "移除扩张",
}))
	add("combat", "expand." + key, title, "plan", key === "remove" ? "danger" : "write");
add("combat", "bot.warmode", "切换战争模式", "", "danger", "切换全局手动战争标志。");
query("combat", "nuker.list", "请求队列");
add("combat", "nuker.cancel", "取消请求", "id");
add("combat", "nuker.clear", "清理请求队列", "", "danger");
for (const [key, title, params] of [
	["launch", "执行发射标记", "rooms?"],
	["request", "创建请求", "target x y num? ttl? rooms?"],
	["cluster", "生成多点标记", "target num? rooms?"],
])
	add("combat", "nuker." + key, title, params, "danger", "兼容入口，当前主线未实现实际发射。");
query("flag", "flag.list", "游戏旗帜清单");
add(
	"flag",
	"flag.create",
	"放置旗帜",
	"room x y flag color? secondary?",
	"danger",
	"命令旗可能直接触发自动化。",
);
add("flag", "flag.move", "移动旗帜", "flag room x y", "danger");
add("flag", "flag.color", "调整颜色", "flag color secondary?");
add("flag", "flag.remove", "移除旗帜", "flag", "danger");
for (const [key, title] of Object.entries({
	cpu: "CPU 报告",
	invariant: "不变量检查",
	moveRate: "移动执行率",
	tasks: "任务账本",
	worktile: "采集工作位",
}))
	query("diag", "diag." + key, title, key === "worktile" ? "creep" : "");
query("diag", "qos.getQoS", "服务质量");
query("diag", "qos.isCpuBreakerTripped", "CPU 限制状态");
query("diag", "qos.shouldRun", "调度条件", "options?");
query("diag", "qos.isTickAligned", "周期对齐", "every offset? tick?");
add("diag", "qos.updateQoS", "刷新服务质量");
add("diag", "qos.noteTickCpu", "登记 CPU 采样", "used", "danger");
query("diag", "event.list", "延迟事件", "phase?");
query("diag", "event.get", "查看延迟事件", "id");
add("diag", "event.cancel", "取消延迟事件", "id");
add("system", "bot.mode", "全局运行模式", "botMode");
add("system", "bot.stats", "切换统计旗");
add("system", "bot.pixel", "切换 Pixel 生成");
query("system", "whitelist.show", "查看白名单");
add("system", "whitelist.add", "加入白名单", "id");
add("system", "whitelist.remove", "移出白名单", "id");
for (const [key, title] of Object.entries({
	site: "移除全部工地",
	flag: "移除全部旗帜",
	mission: "清理任务池",
	boostTask: "清空强化任务",
}))
	add("system", "clear." + key, title, key === "mission" ? "room pool" : "room", "danger");
add("system", "log", "发送日志", "text args?");
query("system", "b2b.key", "通信配置状态", "", "仅查看状态，组密钥由游戏端管理。");
add("system", "b2b.add", "添加通信成员", "name");
query("system", "b2b.members", "通信成员");
add("system", "b2b.send", "发送组消息", "msg");
query("system", "b2b.inbox", "查看组消息", "length?");
for (const [key, title] of Object.entries({
	"": "使用说明",
	Room: "房间",
	Layout: "布局",
	Info: "信息",
	Nuke: "请求",
	Team: "小队",
	Mine: "外矿",
	Road: "道路",
	Market: "市场",
	Lab: "实验室",
	Factory: "工厂",
	Power: "Power",
	Expand: "扩张",
	Spawn: "孵化",
	Terminal: "终端",
	Resource: "资源",
	Other: "其他",
}))
	query("help", "help" + key, title + "帮助");
export const frequent = [
	"room.mode",
	"layout.auto",
	"Nexus.modes",
	"Nexus.metrics",
	"Nexus.economy",
	"Nexus.remote.list",
	"Nexus.remote.pin",
	"Nexus.remote.clear",
	"diag.tasks",
	"info.room",
	"spawn.unit",
	"flag.create",
];
types.scheduled = [
	"延迟指令",
	"choice",
	commands.filter((c) => c.kind === "write" && !c.id.startsWith("event.")).map((c) => c.id),
];
types.fields = ["指令参数", "object", '{"room":"W2N2","enable":"true"}'];
add(
	"diag",
	"event.add",
	"安排一次延迟指令",
	"scheduled fields delay phase?",
	"danger",
	"按目录参数名填写 JSON，值用字符串。仅在当前游戏进程内有效。",
);
for (const c of commands) {
	if (c.id.startsWith("spawn."))
		c.note = "直接申请孵化，返回码不保证已出生，请对照房间的孵化状态和日志。";
	if (c.id === "clear.mission") c.note = "兼容池清理，不清除 Nexus 任务板。";
	if (c.id === "resource.transport.task")
		c.note = "向任务板登记搬运需求，非能源任务需核对执行情况。";
}
