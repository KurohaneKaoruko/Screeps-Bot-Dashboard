import { flagTemplates, formatFlag } from './flags.js';
import { BrowserClient } from './browser-client.js';
import { openAccountDialog } from './account-dialog.js';
import { buildExpression as expression } from './protocol.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attr = escape;
const num = (value, digits = 0) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US', { maximumFractionDigits: digits }) : '—';
const compact = value => {
    if (!Number.isFinite(Number(value))) return '—';
    const number = Number(value);
    for (const [size, suffix] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (Math.abs(number) >= size) return `${(number / size).toFixed(Math.abs(number) >= size * 10 ? 1 : 2).replace(/\.?0+$/, '')}${suffix}`;
    return num(number);
};
const percent = (value, total) => total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0;
const sum = values => values.reduce((total, value) => total + (Number(value) || 0), 0);
const time = value => new Date(value).toLocaleTimeString('zh-CN', { hour12: false });
const signed = value => `${value >= 0 ? '+' : ''}${compact(value)}`;
const plain = value => String(value).replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/?[a-zA-Z][a-zA-Z0-9]*(?:\s[^<>]*)?>/g, '');
const colors = { accent: '#bddba7', blue: '#92b5dd', yellow: '#d5b57b', red: '#e39898', violet: '#b2a2d4' };
const paths = {
    overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    rooms: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M9 21v-8h6v8"/>',
    resources: '<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5M12 13v8"/>',
    production: '<path d="M4 21V10l6 4V9l7 4V3h3v18Z"/><path d="M7 17v1m5-1v1m5-1v1"/>',
    market: '<path d="M3 17 9 11l4 4 8-10M15 5h6v6"/>',
    mine: '<path d="m14 3 7 7-3 3-7-7ZM13 8 3 20l2 1L16 11M4 4c5-2 11 1 15 5"/>',
    combat: '<path d="m14 3 7 0 0 7L7 21l-4-4ZM4 4l5 5m6 6 5 5M2 10l8-8M14 22l8-8"/>',
    flag: '<path d="M4 22V3m0 1c6-5 10 5 16 0v11c-6 5-10-5-16 0"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
    settings: '<path d="m9 3-1 3-3 1 0 3-2 2 2 2v3l3 1 1 3h6l1-3 3-1v-3l2-2-2-2V7l-3-1-1-3Z"/><circle cx="12" cy="12" r="3"/>',
    command: '<path d="m5 6 6 6-6 6m8 0h6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    external: '<path d="M14 3h7v7m0-7L10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/>',
    energy: '<path d="m13 2-9 12h7l-1 8 10-12h-7Z"/>',
    credit: '<circle cx="12" cy="12" r="9"/><path d="M15 8h-4a4 4 0 0 0 0 8h4M9 12h5"/>',
    creeps: '<rect x="6" y="7" width="12" height="13" rx="4"/><path d="M9 7V4h6v3m-9 5H2m4 5H2m16-5h4m-4 5h4M9 11v1m6-1v1m-6 4h6"/>',
    lab: '<path d="M9 3h6m-5 0v7L4 19c-.7 1 .1 2 1.2 2h13.6c1.1 0 1.9-1 1.2-2l-6-9V3M7 15h10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M19 11a7 7 0 0 0-12-5L4 9m16 6-3 3A7 7 0 0 1 5 13"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-9 12h6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    connect: '<path d="m9 15 6-6m-7 3-2 2a4 4 0 0 0 6 6l2-2m-4-12 2-2a4 4 0 0 1 6 6l-2 2"/>',
    shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
    star: '<path d="m12 3 3 6 6 1-4.5 4.5 1 6.5-5.5-3-5.5 3 1-6.5L3 10l6-1Z"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    warning: '<path d="m12 3 10 17H2Zm0 6v4m0 3v1"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
    book: '<path d="M3 4h7a2 2 0 0 1 2 2v15a3 3 0 0 0-3-2H3Zm18 0h-7a2 2 0 0 0-2 2v15a3 3 0 0 1 3-2h6Z"/>',
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.command}</svg>`;
const badge = (text, color = '') => `<span class="badge ${color}">${escape(text)}</span>`;
const button = (label, action, options = {}) => `<button class="btn ${options.class || ''}" data-action="${attr(action)}" ${options.id ? `data-id="${attr(options.id)}"` : ''} ${options.disabled ? 'disabled' : ''}>${options.icon ? icon(options.icon) : ''}${escape(label)}</button>`;
const commandButton = (id, label, className = 'small', prefill = {}) => `<button class="btn ${className}" data-action="command" data-id="${attr(id)}" data-prefill="${attr(JSON.stringify(prefill))}">${escape(label)}</button>`;
const bar = (value, color = colors.accent) => `<div class="progress-track"><div class="progress-fill" style="width:${Math.max(0, Math.min(100, Number(value) || 0))}%;background:${color}"></div></div>`;
const panel = (title, body, options = {}) => `<section class="panel ${options.class || ''}"><div class="panel-head"><div><div class="panel-title">${options.icon ? icon(options.icon) : ''}${title}</div>${options.subtitle ? `<div class="panel-subtitle">${options.subtitle}</div>` : ''}</div>${options.action || ''}</div>${body}${options.foot ? `<div class="panel-foot">${options.foot}</div>` : ''}</section>`;
const empty = (title, message, action = '') => `<div class="empty">${icon('resources')}<h3>${escape(title)}</h3><p>${escape(message)}</p>${action}</div>`;
const table = (headers, rows) => `<div class="table-scroll-hint">表格可左右滑动查看</div><div class="table-wrap" tabindex="0" role="region" aria-label="数据表格，可左右滑动"><table class="data-table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}">${empty('暂无数据', '当前范围内没有匹配的条目。')}</td></tr>`}</tbody></table></div>`;
const jsonBlock = data => `<pre class="preformatted">${escape(JSON.stringify(data, null, 2))}</pre>`;
const readStored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(`rosmarin.${key}`)) ?? fallback; } catch { return fallback; } };
const store = (key, value) => { try { localStorage.setItem(`rosmarin.${key}`, JSON.stringify(value)); } catch { toast('浏览器无法保存本地配置', 'error'); } };

const nav = [
    ['overview', '总览', 'overview', 'OVERVIEW'], ['rooms', '房间管理', 'rooms', 'ROOMS'], ['resources', '资源与物流', 'resources', 'RESOURCES'],
    ['production', '生产与合成', 'production', 'PRODUCTION'], ['market', '市场交易', 'market', 'MARKET'], ['mine', '外矿与道路', 'mine', 'OUTPOSTS'],
    ['combat', '作战与扩张', 'combat', 'OPERATIONS'], ['flags', '旗帜工作台', 'flag', 'FLAGS'], ['commands', '全部手操指令', 'command', 'COMMANDS'],
    ['console', '实时控制台', 'terminal', 'CONSOLE'], ['settings', '连接与设置', 'settings', 'SETTINGS'],
];
const state = {
    page: nav.some(n => n[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'overview',
    bootstrap: null, snapshot: null, demo: null, mode: 'demo', status: { state: 'disconnected' }, selection: null,
    history: [], logs: [], audit: [], notice: '', room: 'all', chart: 'cpu', range: 'all',
    commandGroup: 'all', commandSearch: '', flagCategory: 'all', resourceSearch: '', resourceSort: 'amount',
    favorites: readStored('favorites', []), presets: readStored('presets', {}), logFilter: 'all', logPaused: false,
    drawer: null, renderedTick: null, lastSnapshotAt: 0,
};
let browserClient = null;
const data = () => state.mode === 'demo' ? state.demo : state.snapshot;
const roomList = () => (data()?.rooms || []).filter(room => state.room === 'all' || room.name === state.room);
const selectionLabel = () => state.selection ? `${state.selection.server} / ${state.selection.account} / ${state.selection.shard}` : '未连接游戏';
const commandById = id => state.bootstrap.commands.find(command => command.id === id);
const isLive = () => state.mode === 'live' && state.status.state === 'connected';

function toast(message, type = '') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    $('#toasts').append(el);
    setTimeout(() => el.remove(), 5000);
}

async function api(route, body) {
    if (route === 'bootstrap' || route === 'demo') {
        const response = await fetch('./' + route + '.json', { credentials: 'omit', cache: 'no-store' });
        if (!response.ok) throw new Error('缺少构建数据，请重新部署面板');
        return response.json();
    }
    if (route === 'disconnect') return browserClient?.disconnect();
    if (route === 'command') return browserClient.command(body);
    throw new Error('不支持的操作');
}

function renderChrome() {
    const d = data();
    const current = nav.find(n => n[0] === state.page);
    const live = isLive();
    $('#sidebar').innerHTML = `
        <div class="brand"><img src="./icon.svg" alt=""><div><strong>Rosmarin<span style="color:var(--accent)">.</span></strong><small>SCREEPS COMMAND CENTER</small></div></div>
        <button class="workspace" data-action="connect"><span class="avatar">R</span><span class="meta"><strong>${escape(state.mode === 'demo' ? '我的工作区' : d?.username || state.selection?.account || '选择工作区')}</strong><small>${state.mode === 'demo' ? '离线演示工作区' : escape(state.selection?.server || '尚未连接')}</small></span>${icon('down')}</button>
        <div class="nav-scroll"><div class="nav-label">WORKSPACE</div>
        ${nav.slice(0, 8).map(item => `<a class="nav-item ${state.page === item[0] ? 'active' : ''}" href="#${item[0]}">${icon(item[2])}<span>${item[1]}</span>${item[0] === 'rooms' ? `<span class="count">${d?.rooms.length || 0}</span>` : ''}</a>`).join('')}
        <div class="nav-divider"></div><div class="nav-label">CONTROL CENTER</div>
        ${nav.slice(8).map(item => `<a class="nav-item ${state.page === item[0] ? 'active' : ''}" href="#${item[0]}">${icon(item[2])}<span>${item[1]}</span></a>`).join('')}</div>
        <div class="sidebar-bottom"><div class="identity"><span><span class="status-dot ${state.mode === 'demo' ? 'demo' : live ? 'live' : 'error'}"></span> <small>${state.mode === 'demo' ? 'DEMO WORKSPACE' : live ? 'SYSTEM CONNECTED' : 'SYSTEM OFFLINE'}</small></span><button class="icon-btn" data-action="connect" aria-label="连接设置">${icon('settings')}</button></div><p>迷迭香 Bot <span class="mono">v${escape(d?.version || '1.19.1')}</span></p></div><button class="icon-btn mobile-close" data-action="menu" aria-label="关闭菜单">${icon('close')}</button>`;
    $('#topbar').innerHTML = `<div class="breadcrumb"><button class="icon-btn mobile-menu" data-action="menu" aria-controls="sidebar" aria-expanded="false" aria-label="打开导航">${icon('menu')}</button><span class="home-crumb">指挥中心</span><span class="home-crumb">/</span><span>${current[1]}</span></div><div class="header-right"><button class="search-trigger" data-action="palette" aria-label="搜索指令和页面">${icon('search')}<span>搜索指令、跳转功能…</span><kbd>⌘ K</kbd></button><div class="header-divider"></div><button class="shard-tag icon-btn" style="width:auto;gap:7px" data-action="connect" aria-label="切换连接"><span class="status-dot ${state.mode === 'demo' ? 'demo' : live ? 'live' : 'error'}"></span>${escape(d?.shard || state.selection?.shard || 'OFFLINE')}</button><button class="icon-btn" data-action="alerts" aria-label="查看告警">${icon('bell')}</button><div class="top-avatar">${escape((d?.username || 'R').slice(0, 1).toUpperCase())}</div></div>`;
    setSidebar($('#sidebar').classList.contains('open'));
    renderFooter();
}

function renderFooter() {
    const d = data();
    const age = d ? Math.max(0, Math.floor((Date.now() - d.timestamp) / 1000)) : 0;
    const freshness = state.mode === 'demo' ? '演示数据 · 不发送游戏操作' : d ? `${age}s 前采样 · Tick ${num(d.tick)}` : '等待 bot 数据快照';
    $('#footer').innerHTML = `<span><span class="status-dot ${state.mode === 'demo' ? 'demo' : isLive() ? 'live' : ''}"></span>${freshness}</span><span class="footer-extra">ROSMARIN / ${state.bootstrap?.commands.length || 0} COMMANDS / BROWSER</span><span>凭据仅存此浏览器 ${icon('shield')}</span>`;
}

function pageHeading(title, subtitle, action = '') {
    const current = nav.find(n => n[0] === state.page);
    return `<div class="page-heading"><div><div class="eyebrow">${current[3]} / ROSMARIN</div><h1>${title}</h1><p>${subtitle}</p></div><div class="page-actions">${action}</div></div>`;
}

function scopePicker() {
    return `<select class="control room-picker" id="scope-room" aria-label="数据房间范围"><option value="all">全部房间</option>${(data()?.rooms || []).map(room => `<option ${state.room === room.name ? 'selected' : ''}>${escape(room.name)}</option>`).join('')}</select>`;
}

function notice() {
    if (state.mode === 'demo') return `<div class="notice-bar"><span class="notice-text">${icon('globe')}<span>当前为离线演示，展示面板功能。所有游戏操作均已隔离，不会修改真实数据。</span></span>${button('连接我的 Bot', 'connect', { class: 'small' })}</div>`;
    const age = data() ? Date.now() - data().timestamp : 0;
    const message = state.notice || (state.status.state !== 'connected' ? '游戏连接未就绪，写操作已禁用；重连不会重新发送历史指令。' : age > 180000 ? '数据快照已超过 3 分钟未更新，请检查游戏是否暂停、CPU 状态或采样设置。' : '');
    if (isLive() && state.status.readOnly && !message) return `<div class="notice-bar"><span class="notice-text">${icon('shield')}官方服务器为只读模式，可复制指令到游戏控制台执行。</span>${button('管理账号', 'connect', { class: 'small' })}</div>`;
    return message ? `<div class="notice-bar ${state.status.state !== 'connected' ? 'error' : ''}"><span class="notice-text">${icon('warning')}<span>${escape(message)}</span></span>${button('检查连接', 'connect', { class: 'small' })}</div>` : '';
}

function sparkline(values, color = colors.accent, width = 100, height = 26) {
    if (values.length < 2) return `<svg class="metric-mini" viewBox="0 0 ${width} ${height}"><path d="M0 ${height / 2}H${width}" stroke="#3b4148" stroke-width="1"/></svg>`;
    const low = Math.min(...values), high = Math.max(...values), delta = high - low || 1;
    const points = values.map((v, i) => `${i / (values.length - 1) * width},${height - 3 - (v - low) / delta * (height - 6)}`).join(' ');
    return `<svg class="metric-mini" viewBox="0 0 ${width} ${height}" aria-hidden="true"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}

function chartHistory() {
    if (state.mode !== 'demo') return state.history;
    return Array.from({ length: 48 }, (_, i) => ({ time: Date.now() - (47 - i) * 60000, tick: 58293000 + i * 20, cpu: 30 + Math.sin(i * .65) * 5 + Math.sin(i * 2.1) * 2 + i * .08, bucket: 9400 + i * 8 + Math.sin(i) * 50, energy: 1740000 + i * 1000 + Math.sin(i * .3) * 12000 }));
}

function lineChart() {
    const d = data();
    let history = chartHistory();
    if (state.range !== 'all') history = history.filter(h => Date.now() - h.time < Number(state.range) * 60000);
    const key = state.chart;
    const color = key === 'bucket' ? colors.blue : colors.accent;
    const title = { cpu: 'CPU 使用量', energy: '全局能量储备', bucket: 'CPU Bucket' }[key];
    const tabs = `<div class="tab-pills">${['cpu', 'energy', 'bucket'].map(value => `<button data-action="chart" data-id="${value}" class="${key === value ? 'active' : ''}">${{ cpu: 'CPU', energy: '能量', bucket: 'Bucket' }[value]}</button>`).join('')}</div>`;
    let content = `<div class="chart-legend"><span><i class="legend-dot" style="background:${color}"></i>${title}</span>${key === 'cpu' ? `<span><i class="legend-dot" style="background:#6e7886"></i>CPU 配额 ${num(d.cpu.limit)}</span>` : ''}<span style="margin-left:auto">${state.mode === 'demo' ? '演示趋势' : `${history.length} 个有效采样`}</span></div>`;
    if (history.length < 2) content += '<div class="chart-empty">正在积累真实采样点，至少两个快照后显示趋势</div>';
    else {
        const values = history.map(h => h[key]);
        const max = key === 'cpu' ? Math.max(d.cpu.limit, ...values) * 1.12 : key === 'bucket' ? 10000 : Math.max(...values) * 1.08;
        const low = key === 'energy' ? Math.min(...values) * .92 : 0;
        const x = index => 44 + index / (values.length - 1) * 638;
        const y = value => 156 - (value - low) / (max - low || 1) * 140;
        const points = values.map((value, index) => `${x(index).toFixed(2)},${y(value).toFixed(2)}`).join(' ');
        const area = `${x(0)},156 ${points} ${x(values.length - 1)},156`;
        content += `<div class="line-chart"><svg viewBox="0 0 700 190" role="img" aria-label="${title}，${history.length} 个采样点" preserveAspectRatio="none">${[0, .25, .5, .75, 1].map(part => { const value = low + (max - low) * part; return `<line x1="44" y1="${y(value)}" x2="682" y2="${y(value)}" stroke="#2b2e33" stroke-dasharray="3 5"/><text x="0" y="${y(value) + 3}" class="chart-axis">${key === 'energy' ? compact(value) : num(value)}</text>`; }).join('')}${key === 'cpu' ? `<line x1="44" x2="682" y1="${y(d.cpu.limit)}" y2="${y(d.cpu.limit)}" stroke="#626c79" stroke-dasharray="5 5"/>` : ''}<polygon points="${area}" fill="${color}" opacity=".035"/><polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.7" vector-effect="non-scaling-stroke"/><circle cx="${x(values.length - 1)}" cy="${y(values.at(-1))}" r="3" fill="${color}"/>${[0, .25, .5, .75, 1].map(part => { const index = Math.round(part * (history.length - 1)); return `<text x="${x(index)}" y="181" text-anchor="${part === 0 ? 'start' : part === 1 ? 'end' : 'middle'}" class="chart-axis">${time(history[index].time).slice(0, 5)}</text>`; }).join('')}</svg></div>`;
    }
    content += `<div class="chart-info"><span>${state.mode === 'demo' ? '离线演示 · 示例走势' : '按快照时间绘制 · 相同 Tick 不重复记点'}</span><select class="control" id="chart-range" aria-label="图表时间范围">${[['30', '最近 30 分钟'], ['120', '最近 2 小时'], ['all', '全部采样']].map(([value, label]) => `<option value="${value}" ${state.range === value ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`;
    return panel('运行趋势', content, { subtitle: 'PERFORMANCE & ECONOMY', action: tabs });
}

function roomStatus(room) { return room.hostiles > 0 ? badge(`${room.hostiles} 敌对单位`, 'red') : room.config.mode === 'stop' ? badge('已暂停', 'yellow') : room.energyState === 'LOW' || room.energyState === 'CRITICAL' ? badge('能量偏低', 'yellow') : badge('运行正常', 'green'); }
function roomRows(rooms) {
    return rooms.map(room => `<tr><td><button class="text-link room-cell" data-action="room-detail" data-id="${attr(room.name)}"><span class="room-glyph">${icon('rooms')}</span><span class="room-name">${escape(room.name)}</span></button></td><td>${badge(`RCL ${room.rcl}`)}<div class="mini-bar"><i style="width:${room.rcl === 8 ? 100 : percent(room.progress, room.progressTotal)}%"></i></div></td><td><span class="number">${compact(room.energy)}</span><div class="dim" style="font-size:9px">${room.config.mode || '未托管'} · ${escape(room.config.layout || '—')}</div></td><td class="number">${num(room.creeps)}</td><td>${roomStatus(room)}</td><td><button class="icon-btn" data-action="room-detail" data-id="${attr(room.name)}" aria-label="管理 ${attr(room.name)}">${icon('chevron')}</button></td></tr>`);
}

function overview() {
    const d = data(), rooms = roomList();
    const energy = sum(rooms.map(room => room.energy));
    const delta = sum(rooms.map(room => d.stats.energyRise?.[room.name]));
    const creepCount = sum(rooms.map(room => room.creeps));
    const history = chartHistory();
    const metric = (title, value, unit, subtitle, glyph, trend, color = colors.accent) => `<section class="metric"><div class="metric-top"><span>${title}</span>${icon(glyph)}</div><div class="metric-number">${value}<small>${unit}</small></div><div class="metric-bottom"><span>${subtitle}</span>${sparkline(trend, color)}</div></section>`;
    const quick = [['room.start', '启动新房间', '房间托管与自动布局', 'plus'], ['spawn.role', '快速孵化', '选择角色与数量', 'creeps'], ['terminal.send', '资源调拨', '跨房间终端发送', 'resources'], ['lab.auto.set', '合成计划', '设置自动生产阈值', 'lab']];
    const resourceEntries = Object.entries(d.resources).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const production = rooms.filter(room => room.production.lab || room.production.factory).slice(0, 3);
    return pageHeading('总览', '集中查看所有房间的运行状态与关键指标。', `${scopePicker()}${button('导出快照', 'export', { icon: 'download', class: 'ghost export-btn' })}${button('快捷操作', 'palette', { icon: 'plus', class: 'primary' })}`) + notice() +
        `<div class="metrics">${metric('CPU 使用', num(d.cpu.used, 2), `/ ${num(d.cpu.limit)}`, `<span class="positive">${percent(d.cpu.used, d.cpu.limit).toFixed(1)}%</span> 配额使用率`, 'cpu', history.map(h => h.cpu))}${metric('能量储备', compact(energy), 'ENERGY', `<span class="${delta >= 0 ? 'positive' : 'negative'}">${signed(delta)}</span> / 统计周期`, 'energy', rooms[0] ? d.stats.energyTrend?.[rooms[0].name] || [] : [], colors.yellow)}${metric('市场资金', compact(d.credits), 'CREDITS', `<span class="${(d.stats.creditChanges || 0) >= 0 ? 'positive' : 'negative'}">${signed(d.stats.creditChanges || 0)}</span> 资金变动`, 'credit', [], colors.blue)}${metric('活跃 Creep', num(creepCount), 'UNITS', `${rooms.length} 个房间 · ${sum(rooms.map(room => room.missions.spawn))} 个孵化任务`, 'creeps', [], colors.violet)}</div>` +
        `<div class="dashboard-grid">${lineChart()}${panel('全局发展', `<div class="progress-block"><div class="progress-row"><span class="muted">GCL <span class="level" style="color:var(--text)">${d.gcl.level}</span></span><small>${percent(d.gcl.progress, d.gcl.progressTotal).toFixed(1)}%</small></div>${bar(percent(d.gcl.progress, d.gcl.progressTotal))}<div class="progress-caption"><span>${compact(d.gcl.progress)} / ${compact(d.gcl.progressTotal)}</span><span>LV.${d.gcl.level + 1}</span></div></div><div class="progress-block"><div class="progress-row"><span class="muted">GPL <span class="level" style="color:var(--text)">${d.gpl.level}</span></span><small>${percent(d.gpl.progress, d.gpl.progressTotal).toFixed(1)}%</small></div>${bar(percent(d.gpl.progress, d.gpl.progressTotal), colors.blue)}<div class="progress-caption"><span>${compact(d.gpl.progress)} / ${compact(d.gpl.progressTotal)}</span><span>LV.${d.gpl.level + 1}</span></div></div><div class="system-line"><span>CPU BUCKET</span><span class="mono positive">${num(d.cpu.bucket)} <span class="dim">/ 10,000</span></span></div><div class="system-line"><span>QoS 调度状态</span>${badge(d.stats.qos?.level || 'unknown', d.stats.qos?.level === 'normal' ? 'green' : 'yellow')}</div>`, { icon: 'globe', subtitle: 'GROWTH & CAPACITY' })}
        ${panel('房间状态', table(['房间', '等级', '能量储备', 'Creeps', '状态', ''], roomRows(rooms)), { subtitle: `${rooms.length} 个房间 / ${rooms.filter(room => room.rcl === 8).length} 个满级房间`, action: '<a class="text-link" href="#rooms">管理房间 ' + icon('arrow') + '</a>', foot: `<span>${icon('shield')} ${rooms.every(room => room.hostiles === 0) ? '当前选中房间未发现敌对单位' : '存在敌对单位，请查看告警'}</span><span>${d.shard}</span>` })}
        ${panel('快捷指令', `<div class="quick-grid">${quick.map(([id, title, subtitle, glyph]) => `<button class="quick-action" data-action="command" data-id="${id}">${icon(glyph)}<span>${title}</span><small>${subtitle}</small></button>`).join('')}</div><div class="quick-note">${icon('command')} 按 <kbd>Ctrl / ⌘ K</kbd> 搜索全部 ${state.bootstrap.commands.length} 个指令</div>`, { subtitle: 'LESS TYPING, MORE CONTROL', action: '<a class="text-link" href="#commands">全部 ' + icon('arrow') + '</a>' })}
        ${panel('资源储量', resourceEntries.map(([key, amount]) => `<div class="resource-row"><span class="resource-key">${resourceSymbol(key)}${escape(key)}</span><span class="number">${num(amount)}</span></div>`).join(''), { subtitle: '仓储、终端及建筑库存汇总', action: '<a class="text-link" href="#resources">查看全部 ' + icon('arrow') + '</a>', foot: '<span>库存不包含 Creep 背包</span>' })}
        ${panel('生产动态', production.length ? production.map(room => `<div class="production-item"><span class="prod-icon">${icon(room.production.lab ? 'lab' : 'production')}</span><div class="prod-meta"><strong>${escape(room.production.lab ? `${room.production.labAtype || '?'} + ${room.production.labBtype || '?'}` : room.production.factoryProduct || 'Factory')}</strong><small>${escape(room.name)} · ${room.production.lab ? 'Lab 合成' : 'Factory 生产'}</small></div>${badge('已启用', 'green')}</div>`).join('') : empty('暂无生产任务', '设置 Lab 或 Factory 计划后，这里将显示生产动态。'), { subtitle: 'PRODUCTION ACTIVITY', action: '<a class="text-link" href="#production">管理 ' + icon('arrow') + '</a>' })}
        ${panel('角色分布', `<div class="role-chart">${Object.entries(d.roles).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([role, count], index) => `<div class="role-row"><span>${escape(role)}</span>${bar(percent(count, Math.max(...Object.values(d.roles))), [colors.accent, colors.blue, colors.yellow, colors.violet][index % 4])}<strong>${count}</strong></div>`).join('')}</div>`, { subtitle: '当前 Shard 全部角色 · 不随房间筛选', action: commandButton('spawn.role', '孵化', 'small ghost') })}
        ${panel('最近操作', state.audit.length ? state.audit.slice(-4).reverse().map(item => `<div class="activity-item"><span class="activity-dot" style="background:${item.state === 'error' ? colors.red : colors.accent}"></span><div class="activity-meta"><p>${escape(item.expression)}</p><small>${time(item.time)} · ${receiptLabel[item.state] || item.state}</small></div></div>`).join('') : empty('指令待命', '所有操作的提交状态与游戏回执都会记录在这里。'), { subtitle: 'COMMAND ACTIVITY', action: '<a class="text-link" href="#console">控制台 ' + icon('arrow') + '</a>' })}</div>`;
}

function resourceSymbol(key) {
    const group = key === 'energy' ? 'energy' : key === 'power' ? 'power' : key.length <= 2 ? 'mineral' : /^[A-Z0-9]+$/.test(key) ? 'compound' : 'commodity';
    const label = key === 'energy' ? 'ϟ' : key === 'power' ? 'P' : key.length < 4 ? key : key.slice(0, 2);
    return `<span class="resource-symbol ${group}">${escape(label)}</span>`;
}

function mapSvg(room, interactive = false) {
    const pattern = `grid-${room.name}`;
    const structures = (room.structures || []).map(s => {
        const fill = { spawn: '#bddba7', storage: '#d5b57b', terminal: '#92b5dd', extension: '#747c6f', tower: '#b2a2d4', lab: '#b2a2d4', road: '#3f4644', factory: '#a5c5b8', rampart: '#4e664a' }[s.type] || '#7a8189';
        return s.type === 'road' ? `<circle cx="${s.x + .5}" cy="${s.y + .5}" r=".3" fill="${fill}"/>` : `<rect x="${s.x + .12}" y="${s.y + .12}" width=".76" height=".76" rx="${s.type === 'lab' || s.type === 'extension' ? '.3' : '.1'}" fill="${fill}"><title>${escape(s.type)} (${s.x}, ${s.y})</title></rect>`;
    }).join('');
    return `<div class="room-map ${interactive ? 'map-interactive' : ''}" ${interactive ? 'data-map="true"' : ''}><svg viewBox="0 0 50 50" role="img" aria-label="${attr(room.name)} 建筑示意图"><defs><pattern id="${pattern}" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="#232825" stroke-width=".045"/></pattern></defs><rect width="50" height="50" fill="#111614"/><rect width="50" height="50" fill="url(#${pattern})"/>${structures}${(room.sources || []).map(s => `<rect x="${s.x}" y="${s.y}" width="1" height="1" fill="#e4ca73"/>`).join('')}${room.controller ? `<path d="m${room.controller.x + .5} ${room.controller.y} .6 .5-.6 .5-.6-.5Z" fill="#e1e5de"/>` : ''}</svg><span class="room-map-label">${interactive ? '点击选择坐标 · ' : ''}STRUCTURES / ${escape(room.name)}<br>建筑示意 · 非地形地图</span></div>`;
}

function controllerProgress(room) {
    const maxed = room.rcl === 8;
    const pct = maxed ? 100 : percent(room.progress, room.progressTotal);
    const value = maxed ? '已满级' : `${num(room.progress)} / ${num(room.progressTotal)}`;
    return `<div class="progress-block room-progress">
        <div class="progress-row"><span class="muted">控制器进度</span><small>${value}</small></div>
        ${bar(pct)}
        <div class="progress-caption"><span>${pct.toFixed(2)}%</span><span>降级倒计时 ${num(room.ticksToDowngrade)} ticks</span></div>
    </div>`;
}

function roomsView() {
    const rooms = roomList();
    return pageHeading('房间管理', '统一管理每个房间的运行状态与节奏。', `${scopePicker()}${commandButton('room.start', '添加房间', 'primary')}`) + notice() + `<div class="three-col">${rooms.map(room => `<section class="room-card"><div class="room-card-head"><span class="room-cell"><span class="room-glyph">${icon('rooms')}</span><strong class="room-name">${room.name}</strong>${badge(`RCL ${room.rcl}`)}</span>${roomStatus(room)}</div>${mapSvg(room)}<div class="room-card-data"><div><small>能量储备</small><strong>${compact(room.energy)}</strong></div><div><small>活跃 Creep</small><strong>${room.creeps}</strong></div><div><small>任务总数</small><strong>${sum(Object.values(room.missions))}</strong></div></div>${controllerProgress(room)}<div class="room-card-bottom">${badge(room.config.mode || '未托管')}${badge(room.config.layout || '未规划')}${room.config.autobuild ? badge('自动建筑', 'green') : ''}</div><div class="room-card-actions">${commandButton('room.mode', '切换模式', 'small ghost', { roomName: room.name })}<button class="text-link" data-action="room-detail" data-id="${room.name}">管理房间 ${icon('arrow')}</button></div></section>`).join('')}</div>`;
}

function resourcesView() {
    const d = data(), rooms = roomList(), inventory = {};
    for (const room of rooms) for (const [key, amount] of Object.entries(room.inventory)) inventory[key] = (inventory[key] || 0) + amount;
    const entries = Object.entries(inventory).filter(([key]) => key.toLowerCase().includes(state.resourceSearch.toLowerCase())).sort((a, b) => state.resourceSort === 'name' ? a[0].localeCompare(b[0]) : b[1] - a[1]);
    const rules = Object.entries(d.resourceRules).filter(([room]) => state.room === 'all' || room === state.room).flatMap(([room, config]) => Object.entries(config).map(([key, limits]) => `<tr><td class="mono">${room}</td><td>${resourceSymbol(key)}${escape(key)}</td><td class="number">${num(limits[0])}</td><td class="number">${limits[1] == null ? '不供应' : num(limits[1])}</td><td>${commandButton('resource.manage.set', '编辑', 'small ghost', { roomName: room, resource: key, data: { target: limits[0], ...(limits[1] == null ? {} : { source: limits[1] }) } })} ${commandButton('resource.manage.remove', '移除', 'small ghost', { roomName: room, resource: key })}</td></tr>`));
    return pageHeading('资源与物流', '看清每一份库存，让资源流向最需要它的地方。', `${scopePicker()}${commandButton('terminal.send', '发送资源', 'primary')}`) + notice() + `<div class="summary-strip"><div class="summary-item"><small>资源种类</small><strong>${Object.keys(inventory).length}</strong></div><div class="summary-item"><small>库存总量</small><strong>${compact(sum(Object.values(inventory)))}</strong></div><div class="summary-item"><small>仓库占用</small><strong>${percent(sum(rooms.map(r => r.storage?.used)), sum(rooms.map(r => r.storage?.capacity))).toFixed(1)}%</strong></div><div class="summary-item"><small>终端占用</small><strong>${percent(sum(rooms.map(r => r.terminal?.used)), sum(rooms.map(r => r.terminal?.capacity))).toFixed(1)}%</strong></div></div><div class="toolbar"><div class="input-search">${icon('search')}<input id="resource-search" placeholder="搜索资源名称…" value="${attr(state.resourceSearch)}" aria-label="搜索资源"></div><div class="toolbar-left"><select class="control" id="resource-sort" aria-label="库存排序"><option value="amount" ${state.resourceSort === 'amount' ? 'selected' : ''}>按库存降序</option><option value="name" ${state.resourceSort === 'name' ? 'selected' : ''}>按资源名称</option></select>${commandButton('resource.transport.task', '房内搬运', 'ghost')}${button('导出 CSV', 'resources-csv', { class: 'ghost', icon: 'download' })}</div></div>${panel('全局库存', table(['资源', '总量', ...rooms.map(r => r.name), '操作'], entries.map(([key, amount]) => `<tr><td>${resourceSymbol(key)}<span class="mono">${escape(key)}</span></td><td class="number">${num(amount)}</td>${rooms.map(room => `<td class="number muted">${num(room.inventory[key] || 0)}</td>`).join('')}<td>${commandButton('terminal.send', '调拨', 'small ghost', { type: key })}</td></tr>`)), { subtitle: '包含已拥有建筑与容器，不包含 Creep 背包' })}<div class="section-gap">${panel('跨房供需阈值', table(['房间', '资源', '需求阈值', '供应阈值', '操作'], rules), { subtitle: '低于需求阈值时补充，超过供应阈值时允许供应', action: commandButton('resource.manage.set', '添加规则', 'small') })}</div>`;
}

function productionView() {
    const d = data(), rooms = roomList();
    const automationRows = (key, command) => Object.entries(d.automation[key] || {}).filter(([name]) => rooms.some(r => r.name === name)).flatMap(([name, items]) => Object.entries(items).map(([product, amount]) => `<tr><td class="mono">${name}</td><td>${resourceSymbol(product)}${escape(product)}</td><td class="number">${amount === 0 ? '无限制' : num(amount)}</td><td>${commandButton(`${command}.auto.set`, '编辑', 'small ghost', { roomName: name, product, amount })} ${commandButton(`${command}.auto.remove`, '移除', 'small ghost', { roomName: name, product })}</td></tr>`));
    return pageHeading('生产与合成', 'Lab、Factory、PowerSpawn，构建你的自动化供应链。', `${scopePicker()}${commandButton('info.craft', '可合成分析', 'ghost')}`) + notice() +
        panel('生产设施', table(['房间', 'Lab 合成', 'Factory 生产', 'PowerSpawn', '操作'], rooms.map(room => `<tr><td class="mono">${room.name}</td><td>${badge(room.production.lab ? '已启用' : '已停止', room.production.lab ? 'green' : '')}<div class="dim">${escape(room.production.labAtype || '—')} + ${escape(room.production.labBtype || '—')}</div></td><td>${badge(room.production.factory ? '已启用' : '已停止', room.production.factory ? 'green' : '')}<div class="dim">${escape(room.production.factoryProduct || '未设置产物')}</div></td><td>${badge(room.production.powerSpawn ? '已启用' : '已停止', room.production.powerSpawn ? 'green' : '')}</td><td>${commandButton(room.production.lab ? 'lab.stop' : 'lab.open', room.production.lab ? '停 Lab' : '开 Lab', 'small ghost', { roomName: room.name })} ${commandButton(room.production.factory ? 'factory.stop' : 'factory.open', room.production.factory ? '停 Factory' : '开 Factory', 'small ghost', { roomName: room.name })} ${commandButton(room.production.powerSpawn ? 'power.stop' : 'power.open', 'Power', 'small ghost', { roomName: room.name })}</td></tr>`)), { subtitle: '开关表示配置状态，实际生产仍受房间模式、库存与冷却限制' }) +
        `<div class="two-col section-gap">${panel('Lab 自动合成', table(['房间', '产物', '库存限额', '操作'], automationRows('AutoLabData', 'lab')), { icon: 'lab', action: commandButton('lab.auto.set', '添加计划', 'small') })}${panel('Factory 自动生产', table(['房间', '产物', '库存限额', '操作'], automationRows('AutoFactoryData', 'factory')), { icon: 'production', action: commandButton('factory.auto.set', '添加计划', 'small') })}</div><div class="three-col section-gap">${[['lab.set', '临时合成任务', '指定产物与数量，立即设置合成底物。'], ['lab.addboost', 'Creep 强化', '创建 Boost 任务或配置固定强化 Lab。'], ['power.auto.set', '自动烧 Power', '设置能量与 Power 储量触发阈值。']].map(([id, title, text]) => panel(title, `<div class="panel-body"><p class="muted" style="font-size:11px">${text}</p>${commandButton(id, '配置', 'small')}</div>`)).join('')}</div><div class="section-gap">${panel('PowerCreep', table(['名称', '等级', '房间', '剩余寿命', '操作'], (d.powerCreeps || []).map(pc => `<tr><td class="mono">${escape(pc.name)}</td><td class="number">${pc.level}</td><td class="mono">${escape(pc.room || '未孵化')}</td><td class="number">${num(pc.ttl)} ticks</td><td>${button('设置出生 / 待机点', 'flag-template', { id: 'pc-idle', class: 'small ghost' })} ${button('移动', 'flag-template', { id: 'pc-move', class: 'small ghost' })} ${button('支援', 'flag-template', { id: 'pc-assist', class: 'small ghost' })}</td></tr>`)), { subtitle: '出生 / 待机、回家、强制移动和支援模式均通过任务旗控制' })}</div>`;
}

function marketView() {
    const d = data(), rooms = roomList();
    const auto = Object.entries(d.automation.AutoMarketData || {}).filter(([name]) => rooms.some(room => room.name === name)).flatMap(([name, tasks]) => tasks.map(task => `<tr><td class="mono">${name}</td><td>${escape(task.resourceType)}</td><td>${badge(task.orderType, task.orderType.includes('buy') ? 'blue' : 'green')}</td><td class="number">${num(task.amount)}</td><td class="number">${task.price == null ? '不限制' : num(task.price, 4)}</td><td>${commandButton('market.auto.remove', '移除', 'small ghost', { roomName: name, resourceType: task.resourceType, orderType: task.orderType })}</td></tr>`));
    return pageHeading('市场交易', '掌握价格与库存，灵活配置买卖策略。', `${scopePicker()}${commandButton('market.lookBuy', '市场询价', 'ghost')}${commandButton('market.auto.sell', '自动交易', 'primary')}`) + notice() + `<div class="summary-strip"><div class="summary-item"><small>可用 Credits</small><strong>${num(d.credits, 2)}</strong></div><div class="summary-item"><small>统计周期资金变化</small><strong class="${(d.stats.creditChanges || 0) >= 0 ? 'positive' : 'negative'}">${signed(d.stats.creditChanges || 0)}</strong></div><div class="summary-item"><small>能量买单均价</small><strong>${num(d.stats.energyAveragePrice, 3)}</strong></div><div class="summary-item"><small>能量卖单均价</small><strong>${num(d.stats.energyAverageSellPrice, 3)}</strong></div></div><div class="toolbar"><div class="toolbar-left">${commandButton('market.dealBuy', '直接购买', 'ghost')}${commandButton('market.dealSell', '直接出售', 'ghost')}${commandButton('market.buy', '创建求购单', 'ghost')}${commandButton('market.sell', '创建出售单', 'ghost')}</div></div>${panel('我的市场订单', table(['资源', '类型', '价格', '剩余量', '房间', '状态', '订单 ID'], d.orders.filter(order => state.room === 'all' || order.room === state.room).map(order => `<tr><td>${resourceSymbol(order.resource)}${escape(order.resource)}</td><td>${badge(order.type, order.type === 'buy' ? 'blue' : 'green')}</td><td class="number">${num(order.price, 4)}</td><td class="number">${num(order.remaining)}</td><td class="mono">${escape(order.room || '跨 Shard')}</td><td>${badge(order.active ? '活跃' : '非活跃', order.active ? 'green' : '')}</td><td class="mono dim">${escape(order.id)}</td></tr>`)), { subtitle: '订单状态来自 Game.market.orders；交易价格可能在下一 Tick 变化' })}<div class="section-gap">${panel('自动交易规则', table(['房间', '资源', '方式', '库存阈值', '价格限制', '操作'], auto), { action: commandButton('market.auto.buy', '新增规则', 'small') })}</div><div class="section-gap">${panel('最近终端流水', table(['Tick', '方向', '资源', '数量', '来源 → 目标', '单价'], d.transactions.sort((a, b) => b.time - a.time).map(t => `<tr><td class="number dim">${num(t.time)}</td><td>${badge(t.direction === 'in' ? '入库' : '出库', t.direction === 'in' ? 'blue' : 'green')}</td><td class="mono">${escape(t.resource)}</td><td class="number">${num(t.amount)}</td><td class="mono">${escape(t.from)} → ${escape(t.to)}</td><td class="number">${t.price == null ? '资源转运' : num(t.price, 4)}</td></tr>`)), { subtitle: '每个方向最多展示最近 8 条快照记录' })}</div>`;
}

function mineView() {
    const rooms = roomList();
    const routes = rooms.flatMap(room => ['energy', 'centerRoom', 'highway'].flatMap(kind => (room.remote[kind] || []).map(target => `<tr><td class="mono">${room.name}</td><td class="mono">${escape(target)}</td><td>${badge({ energy: '能量外矿', centerRoom: '中央九房', highway: '过道监控' }[kind], kind === 'highway' ? 'blue' : 'green')}</td><td>${commandButton('road.recalc', '重算道路', 'small ghost', { sourceRoom: room.name, targetRoom: target })} ${commandButton('mine.remove', '移除', 'small ghost', { sourceRoom: room.name, targetRooms: [target] })}</td></tr>`)));
    return pageHeading('外矿与道路', '向外延伸你的能量网络，统一管理远程采集。', `${scopePicker()}${commandButton('mine.add', '添加外矿', 'primary')}`) + notice() + panel('外矿网络', table(['源房间', '目标房间', '采集类型', '操作'], routes), { subtitle: `${routes.length} 个采集 / 监控目标`, action: commandButton('mine.adds', '批量添加周边', 'small') }) + `<div class="two-col section-gap">${panel('过道采集控制', table(['房间', 'Power', 'Deposit', '任务'], rooms.map(room => `<tr><td class="mono">${room.name}</td><td>${commandButton('mine.auto', room.config.outminePower ? '已开 · 切换' : '已关 · 切换', 'small ghost', { sourceRoom: room.name, type: 'power' })}</td><td>${commandButton('mine.auto', room.config.outmineDeposit ? '已开 · 切换' : '已关 · 切换', 'small ghost', { sourceRoom: room.name, type: 'deposit' })}</td><td class="number">${room.missions.mine || 0}</td></tr>`)), { subtitle: '切换类命令会在执行时翻转当前状态' })}${panel('道路工具', `<div class="quick-grid">${[['road.recalcAll', '重算所有路线'], ['road.health', '检查道路健康'], ['road.show', '游戏内道路预览'], ['mine.mapShow', '外矿大地图连线']].map(([id, title]) => `<button class="quick-action" data-action="command" data-id="${id}">${icon('mine')}<span>${title}</span><small>${id}</small></button>`).join('')}</div>`, { subtitle: 'PLANNING & MAINTENANCE' })}</div><div class="toolbar section-gap"><div class="toolbar-left">${commandButton('mine.power', '派遣 Power 队', 'ghost')}${commandButton('mine.deposit', '派遣 Deposit 队', 'ghost')}${commandButton('mine.cancel', '取消开采任务', 'ghost')}${commandButton('road.validate', '验证道路数据', 'ghost')}</div></div>`;
}

function combatView() {
    const d = data();
    return pageHeading('作战与扩张', '从防线维护到跨 Shard 扩张，谨慎下达每一道指令。', `${commandButton('expand.set', '创建扩张计划', 'primary')}${button('部署小队', 'flag-template', { id: 'team', icon: 'flag' })}`) + notice() + `<div class="alert-card">${icon('shield')} 核弹、小队、战争模式和清理操作需要额外确认。创建战斗旗帜后，bot 会按既有逻辑自动执行。</div><div class="two-col">${panel('作战控制', `<div class="quick-grid">${[['room.defendmode', '设置防御模式', 'shield'], ['room.setram', '设置刷墙上限', 'rooms'], ['bot.warmode', '切换战争模式', 'combat'], ['nuker.request', '精确核打击', 'flag']].map(([id, label, glyph]) => `<button class="quick-action" data-action="command" data-id="${id}">${icon(glyph)}<span>${label}</span><small>${id}</small></button>`).join('')}</div>`, { subtitle: 'TACTICAL CONTROL' })}${panel('扩张与援建', `<div class="quick-grid">${[['jump', '占领 + 援建'], ['claim', '指定房间占领'], ['aid-build', '建造支援'], ['aid-energy', '能量支援']].map(([id, label]) => `<button class="quick-action" data-action="flag-template" data-id="${id}">${icon('flag')}<span>${label}</span><small>可视化配置任务旗帜</small></button>`).join('')}</div>`, { subtitle: 'EXPANSION & SUPPORT' })}</div><div class="section-gap">${panel('小队数据', Object.keys(d.teams).length ? `<div class="panel-body">${jsonBlock(d.teams)}</div>` : empty('暂无活动小队', '通过任务旗帜部署小队后，可在这里查看 bot 保存的队伍数据。', button('部署小队', 'flag-template', { id: 'team', class: 'small' })), { action: commandButton('helpTeam', '小队配置帮助', 'small ghost') })}</div><div class="section-gap">${panel('扩张计划', table(['计划 ID', '孵化房间', '目标', '状态', '操作'], Object.values(d.expansion).map(plan => `<tr><td class="mono">${escape(plan.id)}</td><td class="mono">${escape(plan.homeShard)}/${escape(plan.homeRoom)}</td><td class="mono">${escape(plan.targetRoom)}</td><td>${badge(plan.status || 'unknown')}</td><td>${commandButton(plan.status === 'paused' ? 'expand.resume' : 'expand.pause', plan.status === 'paused' ? '恢复' : '暂停', 'small ghost', { idOrTarget: plan.id })} ${commandButton('expand.remove', '删除', 'small ghost', { idOrTarget: plan.id })}</td></tr>`)), { subtitle: '此表为当前 Shard 本地计划；跨 Shard 汇总请使用 expand.list', action: commandButton('expand.list', '查询全部 Shard', 'small ghost') })}</div><div class="section-gap">${panel('核弹请求队列', table(['ID', '目标', '数量', '创建 Tick', '操作'], (d.nukes.requests || []).map(request => `<tr><td class="mono">${escape(request.id)}</td><td class="mono">${escape(request.roomName)} (${request.x}, ${request.y})</td><td class="number">${request.amount}</td><td class="number">${num(request.createdTick)}</td><td>${commandButton('nuker.cancel', '取消请求', 'small ghost', { id: request.id })}</td></tr>`)), { action: commandButton('nuker.cluster', '多点核打击', 'small ghost') })}</div>`;
}

function flagsView() {
    const categories = [...new Set(flagTemplates.map(template => template.category))];
    const templates = flagTemplates.filter(template => state.flagCategory === 'all' || template.category === state.flagCategory);
    const flags = (data()?.flags || []).filter(flag => state.room === 'all' || flag.room === state.room);
    return pageHeading('旗帜工作台', '把旗帜协议变成表单，不再记忆复杂的命名规则。', `${scopePicker()}${button('自定义旗帜', 'flag-template', { id: 'custom', icon: 'plus', class: 'primary' })}`) + notice() + `<div class="toolbar"><div class="toolbar-left"><select class="control" id="flag-category" aria-label="任务旗分类"><option value="all">全部任务模板 (${flagTemplates.length})</option>${categories.map(category => `<option ${state.flagCategory === category ? 'selected' : ''}>${category}</option>`).join('')}</select><span class="dim" style="font-size:10px">支持无视野房间 · 坐标范围 0–49</span></div></div><div class="template-grid">${templates.map(template => `<button class="template-card" data-action="flag-template" data-id="${template.id}"><div style="display:flex;justify-content:space-between">${icon('flag')}${badge(template.category)}</div><strong>${template.title}</strong><small class="mono">${escape(template.pattern)}</small></button>`).join('')}</div><div class="section-gap">${panel('当前旗帜', table(['名称', '房间', '坐标', '操作'], flags.map(flag => `<tr><td class="mono">${escape(flag.name)}</td><td class="mono">${escape(flag.room)}</td><td class="number">${flag.x}, ${flag.y}</td><td>${commandButton('panel.flag.move', '移动', 'small ghost', { name: flag.name, roomName: flag.room, x: flag.x, y: flag.y })} ${commandButton('panel.flag.remove', '删除', 'small ghost', { name: flag.name })}</td></tr>`)), { subtitle: '旗帜可能触发自动任务；删除旗帜不保证取消已下发的孵化 / 采集任务' })}</div>`;
}

function findCommands(query, group = 'all', prioritizeFavorites = false) {
    const search = query.trim().toLowerCase();
    const matches = state.bootstrap.commands.filter(command => {
        if (group === 'favorites' ? !state.favorites.includes(command.id) : group !== 'all' && command.group !== group) return false;
        return `${command.id} ${command.title} ${command.description} ${state.bootstrap.groups[command.group]}`.toLowerCase().includes(search);
    });
    // 说明可能引用其它指令。输入完整指令名后按 Enter，应打开该指令，而非引用它的条目。
    const rank = command => command.id.toLowerCase() === search ? 2 : Number(prioritizeFavorites && state.favorites.includes(command.id));
    return matches.sort((a, b) => rank(b) - rank(a));
}

function commandCards() {
    const commands = findCommands(state.commandSearch, state.commandGroup);
    return commands.length ? `<div class="command-grid">${commands.map(command => `<div class="command-card"><button class="command-open" data-action="command" data-id="${command.id}"><h3>${escape(state.bootstrap.groups[command.group] || command.group)} · ${escape(command.title)}</h3><code>${escape(command.id)}${command.getter ? '' : '(…) '}</code><p>${escape(command.description)}</p><div class="command-card-bottom">${command.readOnly ? badge('只读查询', 'blue') : badge('手动操作')}${command.dangerous ? badge('需谨慎确认', 'yellow') : ''}${command.fields.some(field => /^(roomName|sourceRoom|home)$/.test(field.name)) ? badge('支持房间预填') : ''}</div></button><button class="icon-btn favorite ${state.favorites.includes(command.id) ? 'active' : ''}" data-action="favorite" data-id="${command.id}" aria-label="${state.favorites.includes(command.id) ? '取消收藏' : '收藏'} ${command.id}">${icon('star')}</button></div>`).join('')}</div>` : empty('没有匹配的指令', '试试其它关键词，或者切换分类。');
}

function commandsView() {
    const counts = {};
    for (const command of state.bootstrap.commands) counts[command.group] = (counts[command.group] || 0) + 1;
    const groupList = [['all', '全部指令', state.bootstrap.commands.length], ['favorites', '我的收藏', state.favorites.length], ...Object.entries(counts).map(([key, count]) => [key, state.bootstrap.groups[key] || key, count])];
    return pageHeading('全部手操指令', `${state.bootstrap.commands.length} 个入口来自预构建的命令目录，包含参数表单与说明。`, `${scopePicker()}${button('搜索指令', 'palette', { icon: 'search', class: 'ghost' })}`) + notice() + `<div class="toolbar"><div class="input-search">${icon('search')}<input id="command-search" placeholder="搜索名称、命令或说明…" aria-label="筛选手操指令" value="${attr(state.commandSearch)}"></div><span class="dim" style="font-size:10px">查询结果、执行回执见实时控制台</span></div><div class="command-layout"><div class="command-groups">${groupList.map(([key, label, count]) => `<button data-action="command-group" data-id="${key}" class="${state.commandGroup === key ? 'active' : ''}">${label}<span>${count}</span></button>`).join('')}</div><div id="command-results">${commandCards()}</div></div>`;
}

function logLines() {
    const logs = state.logs.filter(log => state.logFilter === 'all' || log.kind === state.logFilter);
    return logs.length ? logs.map(log => `<div class="log-line ${log.kind}"><time>${time(log.time)}</time><span class="log-text">${escape(plain(log.text))}</span></div>`).join('') : `<span class="dim">${state.mode === 'demo' ? '离线演示不会连接控制台，也不会伪造执行回执。连接 Bot 后这里会实时显示游戏日志。' : '等待游戏输出…'}</span>`;
}

const receiptLabel = { pending: '等待回执', success: '执行完成', error: '执行失败', unknown: '状态未知' };
function auditRows() {
    return state.audit.slice().reverse().map(item => `<tr><td class="mono dim">${time(item.time)}</td><td style="max-width:440px;white-space:normal;overflow-wrap:anywhere"><code class="mono">${escape(item.expression)}</code><div class="dim" style="font-size:10px">${escape(item.selection?.account)} / ${escape(item.selection?.shard)}</div></td><td>${badge(receiptLabel[item.state] || item.state, { success: 'green', error: 'red', pending: 'blue', unknown: 'yellow' }[item.state])}</td><td style="max-width:320px;white-space:normal;overflow-wrap:anywhere">${escape(typeof item.result === 'object' ? JSON.stringify(item.result) : item.result || '—')}</td></tr>`);
}

function consoleView() {
    return pageHeading('实时控制台', '可视化操作的执行回执与游戏日志，在这里汇合。', `${button('导出日志', 'export-logs', { icon: 'download', class: 'ghost' })}${button('清空显示', 'clear-logs', { icon: 'trash', class: 'ghost' })}`) + notice() + panel('游戏输出', `<div class="console-panel"><div class="console-toolbar"><span class="status-dot ${isLive() ? 'live' : ''}"></span><span class="mono muted">${escape(selectionLabel())}</span><select class="control" id="log-filter" aria-label="日志类型筛选">${[['all', '全部日志'], ['log', 'Log'], ['result', 'Result'], ['error', 'Error']].map(([value, label]) => `<option value="${value}" ${state.logFilter === value ? 'selected' : ''}>${label}</option>`).join('')}</select><button class="text-link" data-action="pause-logs">${state.logPaused ? '继续滚动' : '暂停滚动'}</button></div><div class="console-output" id="console-output" role="log" aria-live="off">${logLines()}</div><form class="console-input" id="raw-command-form"><span class="prompt">›</span><textarea id="raw-command" rows="1" placeholder="${state.status.readOnly ? '输入表达式，复制到游戏控制台执行…' : '高级：输入 JavaScript 表达式，发送前仍需确认…'}" aria-label="高级控制台表达式" ${!isLive() ? 'disabled' : ''}></textarea><button class="btn small" type="submit" ${!isLive() ? 'disabled' : ''}>${state.status.readOnly ? '复制指令' : '预览发送'} ${icon('arrow')}</button></form></div>`, { subtitle: '输出按纯文本渲染，不执行游戏日志中的 HTML / JavaScript' }) + `<div class="section-gap" id="audit-panel">${panel('操作回执', table(['时间', '操作表达式', '状态', '结果'], auditRows()), { subtitle: '当前会话最多保留 100 条记录。状态未知时请检查游戏，不会自动重试。' })}</div>`;
}

function settingsView() {
    const d = data();
    const settings = d?.settings || {};
    const toggle = (title, text, value, id) => `<div class="setting-row"><div><strong>${title}</strong><p>${text}</p></div><button class="switch ${value ? 'on' : ''}" data-action="command" data-id="${id}" aria-label="${title}" aria-pressed="${!!value}"></button></div>`;
    return pageHeading('连接与设置', '手动添加游戏账号，登录信息仅保存在此浏览器。', button(state.status.state === 'disconnected' ? '连接 Bot' : '更换连接', 'connect', { icon: 'connect', class: 'primary' })) + notice() + `<div class="two-col">${panel('游戏连接', `<div class="panel-body"><div class="info-pair"><span>服务器</span><span class="mono">${escape(state.selection?.server || '未选择')}</span></div><div class="info-pair"><span>账号</span><span class="mono">${escape(state.selection?.account || '—')}</span></div><div class="info-pair"><span>Shard</span><span class="mono">${escape(state.selection?.shard || '—')}</span></div><div class="info-pair"><span>状态</span>${badge(state.status.state, isLive() ? 'green' : 'yellow')}</div><p class="field-note">通过连接设置添加、切换或删除账号。断开连接会清空本页数据，已保存的登录信息可单独删除。</p><div class="form-inline">${button('连接设置', 'connect', { class: 'small' })}${button('断开连接', 'disconnect', { class: 'small ghost', disabled: state.status.state === 'disconnected' })}${button('离线演示', 'demo', { class: 'small ghost' })}</div></div>`, { icon: 'connect' })}${panel('采集与性能', `<div class="setting-row"><div><strong>面板专用快照</strong><p>默认每 20 Tick 采集，低桶降频。${state.status.readOnly ? 'WebSocket 实时接收并以 HTTP 每 10 秒兜底。' : 'HTTP 每 10 秒读取。'}</p></div>${commandButton('panel.configure', '调整', 'small')}</div><div class="setting-row"><div><strong>CPU Profiler</strong><p>排查性能时临时开启，会额外采样每个对象的 CPU。</p></div><button class="switch ${settings.profiler ? 'on' : ''}" data-action="command" data-id="panel.profiler" data-prefill="${attr(JSON.stringify({ enabled: !settings.profiler }))}" aria-label="切换 CPU 采样" aria-pressed="${!!settings.profiler}"></button></div><div class="setting-row"><div><strong>CPU 分析报告</strong><p>读取阶段均值与上个采样 Tick 的热点对象。</p></div>${commandButton('diag.cpu', '查看', 'small ghost')}</div>`, { icon: 'cpu' })}${panel('全局控制', `${toggle('战争模式', '切换后影响生产、外矿与其它自动化模块。', settings.warmode, 'bot.warmode')}${toggle('Pixel 生成', '满足 CPU Bucket 条件时自动生成 Pixel。', settings.pixel, 'bot.pixel')}${toggle('游戏内 HUD', '仅控制 ALL/stats 旗帜，不影响 Web 面板采样。', settings.hud, 'bot.stats')}<div class="setting-row"><div><strong>新房自动托管</strong><p>自动启动以后占领的房间，支持预设模式与布局。</p></div>${commandButton('room.auto', '设置', 'small ghost')}</div>`, { icon: 'settings' })}${panel('白名单与本地配置', `<div class="panel-body"><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px">${(settings.whitelist || []).map(name => badge(name, 'green')).join('') || '<span class="dim">暂无白名单</span>'}</div><div class="toolbar-left">${commandButton('whitelist.add', '添加玩家', 'small')}${commandButton('whitelist.remove', '移除玩家', 'small ghost')}</div><div class="drawer-section"><h3>浏览器配置</h3><p class="field-note">收藏和参数预设保存在当前浏览器。导出仅包含预设与收藏，不包含连接凭据。</p><div class="toolbar-left">${button('导出配置', 'export-config', { class: 'small ghost' })}${button('导入配置', 'import-config', { class: 'small ghost' })}</div><input id="config-file" type="file" accept="application/json,.json" hidden></div></div>`, { icon: 'shield' })}</div>${d?.profiler ? `<div class="section-gap">${panel('最近 CPU 采样', `<div class="panel-body">${jsonBlock(d.profiler)}</div>`)}</div>` : ''}`;
}

function renderMain() {
    const views = { overview, rooms: roomsView, resources: resourcesView, production: productionView, market: marketView, mine: mineView, combat: combatView, flags: flagsView, commands: commandsView, console: consoleView, settings: settingsView };
    if (!data() && !['commands', 'console', 'settings', 'flags'].includes(state.page)) {
        $('#main').innerHTML = pageHeading(nav.find(item => item[0] === state.page)[1], '连接游戏后展示真实的 Bot 统计数据。') + notice() + panel('等待数据', empty('尚未收到数据快照', '首次使用请先构建并推送当前 bot 代码，再连接服务器。也可以切换离线演示查看完整面板。', `${button('连接 Bot', 'connect', { class: 'primary' })} ${button('离线演示', 'demo', { class: 'ghost' })}`));
    } else $('#main').innerHTML = views[state.page]();
    document.title = `${nav.find(item => item[0] === state.page)[1]} · Rosmarin`;
    if (state.page === 'console' && !state.logPaused) scrollLogs();
}

function render() { renderChrome(); renderMain(); }
const mobileLayout = matchMedia('(max-width: 900px)');
function syncScrollLock() {
    document.body.style.overflow = state.drawer || $('#dialog').open || mobileLayout.matches && $('#sidebar').classList.contains('open') ? 'hidden' : '';
}
function setSidebar(open) {
    const visible = open && mobileLayout.matches;
    $('#sidebar').classList.toggle('open', visible);
    $('#sidebar').inert = mobileLayout.matches && !visible;
    $('#nav-backdrop').hidden = !visible;
    $('.mobile-menu')?.setAttribute('aria-expanded', String(visible));
    syncScrollLock();
}
function syncViewport() {
    const viewport = window.visualViewport;
    document.documentElement.style.setProperty('--viewport-height', `${viewport?.height || innerHeight}px`);
    document.documentElement.style.setProperty('--viewport-top', `${viewport?.offsetTop || 0}px`);
}
function navigate(page) {
    if (!nav.some(item => item[0] === page)) page = 'overview';
    state.page = page;
    setSidebar(false);
    render();
    window.scrollTo(0, 0);
}

function openDrawer(title, subtitle, content, footer, kind) {
    setSidebar(false);
    closeDrawer();
    const drawer = document.createElement('section');
    drawer.id = 'drawer';
    drawer.className = 'drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', title);
    drawer.innerHTML = `<div class="drawer-head"><div><div class="eyebrow">COMMAND WORKSPACE</div><h2>${escape(title)}</h2><code>${escape(subtitle)}</code></div><button class="icon-btn" data-action="close-drawer" aria-label="关闭操作面板">${icon('close')}</button></div><div class="drawer-body">${content}</div><div class="drawer-foot">${footer}</div>`;
    document.body.append(drawer);
    $('#overlay').hidden = false;
    state.drawer = { kind, returnFocus: document.activeElement };
    syncScrollLock();
    requestAnimationFrame(() => $('button', drawer)?.focus({ preventScroll: true }));
}

function closeDrawer() {
    const focus = state.drawer?.returnFocus;
    $('#drawer')?.remove();
    $('#overlay').hidden = true;
    state.drawer = null;
    syncScrollLock();
    if (focus?.isConnected) focus.focus();
}

const modeNames = { main: '常规', low: '节能', high: '提频', rush: '冲级', mini: '迷你房', stop: '停运' };

function choiceControl(field, index, value, commandId) {
    const choices = field.type === 'boolean' ? [true, false] : field.choices;
    let emptyLabel = '请选择';
    if (field.optional) {
        emptyLabel = field.default === undefined ? '省略此参数' : `使用默认值 · ${field.default}`;
        if (commandId === 'layout.auto' && field.name === 'enable') emptyLabel = '切换当前状态';
    }
    const options = choices.map(choice => {
        let hint;
        if (field.type === 'boolean') hint = choice ? '开启' : '关闭';
        else if (field.name === 'mode' && commandId.startsWith('room.')) hint = modeNames[choice];
        return `<option value="${attr(choice)}" ${value === choice ? 'selected' : ''}>${escape(choice)}${hint ? ` · ${hint}` : ''}</option>`;
    });
    return `<select class="field-control" id="arg-${index}" data-arg="${index}"><option value="">${escape(emptyLabel)}</option>${options.join('')}</select>`;
}

function fieldHtml(field, index, value, commandId) {
    const id = `arg-${index}`;
    const roomField = /^(roomName|sourceRoom|home|room)$/.test(field.name);
    const resourceField = /^(resource|resourceType|resType|product|mineral)$/.test(field.name);
    const placeholder = field.optional ? '留空由 Bot 决定' : '请填写';
    let control;
    if (field.type === 'boolean' || field.choices) control = choiceControl(field, index, value, commandId);
    else if (field.children) control = `<div class="form-grid object-fields">${field.children.map(child => `<div class="form-field"><label for="${id}-${child.name}">${escape(child.label)} ${child.optional ? '<small>可选</small>' : '<span class="required">*</span>'}</label><input class="field-control" id="${id}-${child.name}" data-object="${index}" data-key="${child.name}" ${child.type === 'number' ? 'type="number" step="any"' : 'type="text"'} ${child.name === 'roomName' ? 'list="rooms-options"' : child.name === 'type' ? 'list="resources-options"' : ''} value="${attr(value?.[child.name] ?? '')}" placeholder="${child.optional ? '留空使用默认值' : '请填写'}"></div>`).join('')}</div><span class="field-note">自动组装对象参数，无需编写 JSON。空白可选属性不发送。</span>`;
    else if (field.type === 'json') control = `<textarea class="control" id="${id}" data-arg="${index}" placeholder="${attr(JSON.stringify(field.example || {}, null, 2))}">${value == null ? '' : escape(JSON.stringify(value, null, 2))}</textarea><span class="field-note">标准 JSON，不执行表达式。${field.optional ? '留空省略该参数。' : '支持对象 / 数组。'}</span>`;
    else control = `<input class="field-control" id="${id}" data-arg="${index}" ${field.type === 'number' ? 'type="number" step="any"' : 'type="text"'} ${roomField ? 'list="rooms-options"' : resourceField ? 'list="resources-options"' : field.name === 'role' ? 'list="roles-options"' : ''} placeholder="${field.type === 'list' ? '多个值用空格或逗号分隔' : placeholder}" value="${attr(Array.isArray(value) ? value.join(', ') : value ?? '')}">${field.type === 'list' ? '<span class="field-note">列表将展开为多个参数，不作为单个字符串发送。</span>' : ''}`;
    return `<div class="form-field ${field.type === 'json' || field.type === 'list' ? 'wide' : ''}"><label for="${id}">${escape(field.label)} ${!field.optional ? '<span class="required">*</span>' : '<small>可选</small>'}<small class="mono">${escape(field.name)}</small></label>${control}</div>`;
}

function suggestions() {
    const d = data();
    return `<datalist id="rooms-options">${(d?.rooms || []).map(room => `<option value="${room.name}">`).join('')}</datalist><datalist id="resources-options">${[...new Set(['energy', 'power', 'ops', 'battery', 'XGH2O', 'XGHO2', 'XLHO2', ...Object.keys(d?.resources || {})])].map(key => `<option value="${attr(key)}">`).join('')}</datalist><datalist id="roles-options">${[...new Set([...(state.bootstrap.suggestions?.roles || []), ...Object.keys(d?.roles || {})])].map(role => `<option value="${attr(role)}">`).join('')}</datalist>`;
}

function openCommand(id, prefill = {}) {
    const command = commandById(id);
    if (!command) { toast('未找到命令，请刷新面板', 'error'); return; }
    const fields = command.fields.map(field => ({ ...field }));
    const values = fields.map(field => {
        if (Object.hasOwn(prefill, field.name)) return prefill[field.name];
        if (/^(roomName|sourceRoom|room|home)$/.test(field.name) && state.room !== 'all') return state.room;
        if (field.default !== undefined) return field.default;
        if (field.children) return { ...(field.example || {}), ...(field.children.some(child => child.name === 'roomName') && state.room !== 'all' ? { roomName: state.room } : {}) };
        return field.type === 'json' && !field.optional ? field.example : undefined;
    });
    const batchIndex = fields.findIndex(field => /^(roomName|sourceRoom|room|home)$/.test(field.name));
    const presets = state.presets[id] || [];
    openDrawer(`${state.bootstrap.groups[command.group] || command.group} · ${command.title}`, command.getter ? command.id : `${command.id}(…)`, `
        <p class="drawer-description">${escape(command.description)}</p>
        ${command.dangerous ? '<div class="alert-card">此操作可能影响房间运行、旗帜或作战。发送前请检查目标和参数。</div>' : ''}
        <div class="scope-line">${icon('globe')} ${escape(state.mode === 'demo' ? '离线演示 · 不发送操作' : selectionLabel())}</div>
        <div class="preset-row" style="margin-bottom:18px"><select class="control" id="command-presets" aria-label="已保存参数预设"><option value="">加载参数预设…</option>${presets.map((preset, index) => `<option value="${index}">${escape(preset.name)}</option>`).join('')}</select>${button('保存', 'save-preset', { class: 'small ghost', icon: 'star' })}<button class="icon-btn" data-action="delete-preset" aria-label="删除选中的预设">${icon('trash')}</button></div>
        <form id="command-form"><div class="form-grid">${fields.map((field, index) => fieldHtml(field, index, values[index], id)).join('') || '<div class="dim">该命令无需填写参数。</div>'}</div>${suggestions()}</form>
        ${batchIndex >= 0 && (data()?.rooms.length || 0) > 1 ? `<div class="drawer-section"><h3>多房间批量操作 <span class="dim">（可选，替换主房间参数）</span></h3><div class="batch-rooms">${(data()?.rooms || []).map(room => `<label class="check-chip"><input type="checkbox" name="batch-room" value="${room.name}">${room.name}</label>`).join('')}</div><p class="field-note">按房间顺序提交，每条单独回执；失败或断线停止后续提交，不自动回滚。</p></div>` : ''}
        <div class="drawer-section"><h3>将执行的表达式</h3><div class="preview-code" id="command-preview"></div><div class="field-note" style="margin-top:8px">省略的中间参数用 undefined 保留位置。${state.status.readOnly ? '复制后，请在游戏控制台核对并执行。' : '写操作需要确认，查询直接发送。'}</div><div class="error-message" id="command-error" role="alert"></div></div>`,
        `<div class="hint">${state.mode === 'demo' ? '演示模式 · 可预览，不发送' : escape(state.selection?.shard || '未连接')}<br>不自动重试任何操作</div><div class="toolbar-left">${button('复制指令', 'copy-command', { class: 'ghost', icon: 'copy' })}${state.status.readOnly ? '' : button(command.readOnly ? '执行查询' : '预览并确认', 'execute-command', { class: 'primary', icon: 'arrow' })}</div>`, 'command');
    Object.assign(state.drawer, { command, fields, batchIndex, prefill });
    $('#command-form').addEventListener('input', updatePreview);
    $('#command-form').addEventListener('change', updatePreview);
    $$('input[name="batch-room"]').forEach(input => input.addEventListener('change', updatePreview));
    $('#command-presets').addEventListener('change', () => {
        const preset = state.presets[id]?.[Number($('#command-presets').value)];
        if (!preset || $('#command-presets').value === '') return;
        applyValues(preset.values);
        updatePreview();
    });
    updatePreview();
}

function applyValues(values) {
    state.drawer.fields.forEach((field, index) => {
        if (field.children) {
            for (const child of field.children) $(`[data-object="${index}"][data-key="${child.name}"]`).value = values[index]?.[child.name] ?? '';
            return;
        }
        const el = $(`[data-arg="${index}"]`);
        if (el) el.value = values[index] == null ? '' : field.type === 'json' ? JSON.stringify(values[index], null, 2) : field.type === 'list' && Array.isArray(values[index]) ? values[index].join(', ') : String(values[index]);
    });
}

function readValues() {
    const firstBatch = $('input[name="batch-room"]:checked')?.value;
    return state.drawer.fields.map((field, index) => {
        if (field.children) {
            const value = {};
            for (const child of field.children) {
                const text = $(`[data-object="${index}"][data-key="${child.name}"]`).value.trim();
                if (!text) { if (!child.optional) throw new Error(`请填写「${child.label}」`); continue; }
                value[child.name] = child.type === 'number' ? Number(text) : text;
                if (child.type === 'number' && !Number.isFinite(value[child.name])) throw new Error(`${child.label} 须为有效数字`);
            }
            return value;
        }
        const text = $(`[data-arg="${index}"]`).value.trim();
        if (!text) {
            if (firstBatch && index === state.drawer.batchIndex) return firstBatch;
            if (!field.optional) throw new Error(`请填写「${field.label}」`);
            return null;
        }
        if (field.type === 'number') {
            const value = Number(text);
            if (!Number.isFinite(value)) throw new Error(`${field.label} 须为有效数字`);
            return value;
        }
        if (field.type === 'boolean') return text === 'true';
        if (field.type === 'json') {
            try { const value = JSON.parse(text); if (value === null || typeof value !== 'object') throw new Error(); return value; }
            catch { throw new Error(`「${field.label}」须为有效 JSON 对象或数组`); }
        }
        if (field.type === 'list') {
            const items = text.split(/[\s,，]+/).filter(Boolean);
            if (!items.length && !field.optional) throw new Error(`请填写「${field.label}」`);
            return items;
        }
        if (field.type === 'scalar') return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
        return text;
    });
}

function commandTasks() {
    const { command, batchIndex } = state.drawer;
    const values = readValues();
    const batches = $$('input[name="batch-room"]:checked').map(input => input.value);
    return (batches.length && batchIndex >= 0 ? batches.map(room => values.map((value, index) => index === batchIndex ? room : value)) : [values]).map(args => ({ id: command.id, values: args, expression: expression(command, args) }));
}

function updatePreview() {
    if (state.drawer?.kind !== 'command') return;
    const target = $('#command-preview');
    try {
        target.textContent = commandTasks().map(task => task.expression).join('\n');
        target.classList.remove('invalid');
        $('#command-error').textContent = '';
    } catch (error) { target.textContent = error.message; target.classList.add('invalid'); }
}

function openFlag(templateId) {
    const template = flagTemplates.find(item => item.id === templateId);
    if (!template) return;
    const room = state.room !== 'all' ? state.room : data()?.rooms[0]?.name || '';
    const labels = { config: '队伍 / 强化配置', home: '孵化 / 所属房间', count: '数量 / 次数', interval: '间隔 (tick)', boost: 'Boost 档位', source: '来源房间', builders: '占领前建造数', energy: '准备能量', postBuilders: '占领后建造数', suffix: '备注后缀', pc: 'PowerCreep 名称', name: '自定义旗名', resource: '矿物资源', team: '小队 ID', creep: '单位 / 双人队标识' };
    openDrawer(template.title, template.pattern, `<p class="drawer-description">${escape(template.note || '根据 bot 支持的旗名协议生成任务。创建后由现有旗帜控制器处理，不会绕过原有检查。')}</p><form id="flag-form"><div class="form-grid">${Object.entries(template.fields).map(([key, value]) => `<div class="form-field"><label for="flag-${key}">${labels[key] || key}</label><input class="field-control" id="flag-${key}" data-flag-field="${key}" value="${attr(value === '' && /^(home|source)$/.test(key) ? room : value)}" ${typeof value === 'number' ? 'type="number" step="1" min="0"' : 'type="text"'} ${/^(home|source)$/.test(key) ? 'list="rooms-options"' : ''}></div>`).join('')}<div class="form-field wide"><label for="flag-room">旗帜目标房间 <span class="required">*</span></label><input class="field-control" id="flag-room" value="${attr(room)}" list="rooms-options" placeholder="W1N1"></div><div class="form-field"><label for="flag-x">X 坐标</label><input class="field-control" type="number" min="0" max="49" step="1" id="flag-x" value="25"></div><div class="form-field"><label for="flag-y">Y 坐标</label><input class="field-control" type="number" min="0" max="49" step="1" id="flag-y" value="25"></div><div class="form-field"><label for="flag-color">主颜色</label><select class="field-control" id="flag-color">${colorOptions()}</select></div><div class="form-field"><label for="flag-secondary">副颜色</label><select class="field-control" id="flag-secondary">${colorOptions()}</select></div></div><div class="drawer-section"><h3>建筑示意图 · 点击选点</h3><div id="flag-map"></div></div><div class="drawer-section"><div class="form-field"><label for="flag-memory">初始 Flag Memory <small>标准 JSON</small></label><textarea class="control" id="flag-memory">{}</textarea><span class="field-note">例如核弹限定发射房：{"rooms":["W1N1"]}。初始 Memory 仅在新建时写入。</span></div></div>${suggestions()}</form><div class="drawer-section"><h3>生成的旗名</h3><div class="preview-code" id="flag-preview"></div><div class="error-message" id="flag-error" role="alert"></div></div>`, `<span class="hint">${state.mode === 'demo' ? '演示模式 · 不创建真实旗帜' : '创建后可能立即触发任务'}<br>同名旗帜不会被覆盖</span>${button(state.status.readOnly ? '复制指令' : '预览并创建', 'execute-flag', { icon: 'flag', class: 'primary' })}`, 'flag');
    state.drawer.template = template;
    if (template.id === 'team') {
        $('[data-flag-field="config"]').setAttribute('list', 'team-options');
        $('#flag-form').insertAdjacentHTML('beforeend', `<datalist id="team-options">${(state.bootstrap.suggestions?.teams || []).map(name => `<option value="${attr(name)}">`).join('')}</datalist>`);
    }
    if (template.id.startsWith('pc-')) {
        $('[data-flag-field="pc"]').setAttribute('list', 'pc-options');
        $('#flag-form').insertAdjacentHTML('beforeend', `<datalist id="pc-options">${(data()?.powerCreeps || []).map(pc => `<option value="${attr(pc.name)}">`).join('')}</datalist>`);
    }
    $('#flag-form').addEventListener('input', () => { updateFlagPreview(); });
    $('#flag-room').addEventListener('change', updateFlagMap);
    updateFlagPreview(); updateFlagMap();
}

function colorOptions() { return ['红', '紫', '蓝', '青', '绿', '黄', '橙', '棕', '灰', '白'].map((label, index) => `<option value="${index + 1}" ${index === 4 ? 'selected' : ''}>${index + 1} · ${label}</option>`).join(''); }
function flagValues() {
    const template = state.drawer.template, values = {};
    for (const [key, initial] of Object.entries(template.fields)) {
        const text = $(`[data-flag-field="${key}"]`).value.trim();
        if (!text) throw new Error('请填写全部模板参数');
        if (typeof initial === 'number' && (!Number.isInteger(Number(text)) || Number(text) < 0)) throw new Error('数量 / 间隔须为非负整数');
        values[key] = typeof initial === 'number' ? Number(text) : text;
    }
    const name = formatFlag(template, values), room = $('#flag-room').value.trim();
    const x = Number($('#flag-x').value), y = Number($('#flag-y').value);
    if (!name || name.length > 100) throw new Error('旗名不能为空且不能超过 100 字符');
    if (!/^[EW]\d+[NS]\d+$/.test(room)) throw new Error('目标房间名无效');
    if (![$('#flag-x').value, $('#flag-y').value].every(v => v !== '') || ![x, y].every(v => Number.isInteger(v) && v >= 0 && v <= 49)) throw new Error('坐标须为 0–49 的整数');
    let memory;
    try { memory = JSON.parse($('#flag-memory').value); if (!memory || typeof memory !== 'object' || Array.isArray(memory)) throw new Error(); } catch { throw new Error('Flag Memory 须为有效 JSON 对象'); }
    return [name, room, x, y, memory, Number($('#flag-color').value), Number($('#flag-secondary').value)];
}
function updateFlagPreview() {
    try { const values = flagValues(); $('#flag-preview').textContent = values[0]; $('#flag-preview').classList.remove('invalid'); $('#flag-error').textContent = ''; }
    catch (error) { $('#flag-preview').textContent = error.message; $('#flag-preview').classList.add('invalid'); }
}
function updateFlagMap() {
    const room = data()?.rooms.find(room => room.name === $('#flag-room').value.trim());
    $('#flag-map').innerHTML = room ? mapSvg(room, true) : '<p class="field-note">没有此房间的建筑快照，可直接填写坐标；无视野房间也可以创建旗帜。</p>';
}

function showDialog(title, body, footer, className = '') {
    setSidebar(false);
    const dialog = $('#dialog');
    if (dialog.open) dialog.close();
    dialog.onkeydown = null;
    dialog.className = className;
    dialog.innerHTML = `<div class="dialog-head"><h2>${escape(title)}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭对话框">${icon('close')}</button></div><div class="dialog-body">${body}</div><div class="dialog-foot">${footer}</div>`;
    dialog.showModal();
    syncScrollLock();
    return dialog;
}

function confirmTasks(tasks, options = {}) {
    return new Promise(resolve => {
        const captured = JSON.stringify(state.selection);
        const highRisk = options.dangerous || tasks.some(task => commandById(task.id)?.dangerous);
        const display = tasks.map(task => task.expression || task.raw).join('\n');
        const dialog = showDialog(highRisk ? '请确认高影响操作' : `确认发送${tasks.length > 1 ? ` ${tasks.length} 条指令` : '操作'}`, `<p>操作会发送到以下游戏连接，而不是浏览器演示环境。</p><div class="selection-summary">${escape(selectionLabel())}</div><div class="preview-code">${escape(display)}</div><p>${highRisk ? '操作可能产生不可逆影响。原有游戏安全校验仍然生效，面板不会自动创建房间删除确认旗，也不会自动重试。' : '指令提交不等于执行成功，请以游戏回执和日志为准。'}</p>${tasks.length > 1 ? '<div class="alert-card">批量逐条提交，等待前一条回执后继续。失败 / 状态未知时停止；已完成的操作不会回滚。</div>' : ''}${highRisk ? '<label class="field-note" for="confirm-word">请输入 CONFIRM 以继续</label><input id="confirm-word" class="control confirm-input" autocomplete="off" placeholder="CONFIRM">' : ''}<div class="error-message" id="confirm-error"></div>`, `${button('返回检查', 'close-dialog', { class: 'ghost' })}<button class="btn ${highRisk ? 'danger' : 'primary'}" id="confirm-send" ${highRisk ? 'disabled' : ''}>${icon('arrow')}确认发送</button>`);
        let settled = false;
        const finish = result => { if (settled) return; settled = true; resolve(result); };
        dialog.addEventListener('close', () => finish(false), { once: true });
        if (highRisk) $('#confirm-word').addEventListener('input', event => { $('#confirm-send').disabled = event.target.value !== 'CONFIRM'; });
        $('#confirm-send').addEventListener('click', () => {
            if (!isLive() || captured !== JSON.stringify(state.selection)) { $('#confirm-error').textContent = '连接目标已改变或已断开，请重新预览操作。'; return; }
            finish(true);
            dialog.close();
        });
    });
}

const receiptWaiters = new Map();
function waitForReceipt(id) {
    const existing = state.audit.find(item => item.id === id);
    if (existing && existing.state !== 'pending') return Promise.resolve(existing);
    return new Promise(resolve => {
        const timer = setTimeout(() => { receiptWaiters.delete(id); resolve({ state: 'unknown' }); }, 47000);
        receiptWaiters.set(id, item => { clearTimeout(timer); receiptWaiters.delete(id); resolve(item); });
    });
}

async function submitTasks(tasks, command, raw = false) {
    if (!isLive()) { toast(state.mode === 'demo' ? '演示模式仅预览。连接 Bot 后才能执行操作。' : '游戏未连接，未发送操作。', 'info'); return; }
    if (state.status.readOnly) {
        await copy(tasks.map(task => task.expression || task.raw).join('\n'));
        return;
    }
    const selection = { ...state.selection };
    const session = browserClient?.active;
    const needsConfirm = raw || !command.readOnly || tasks.length > 1;
    if (needsConfirm && !await confirmTasks(tasks, { dangerous: raw })) return;
    const control = $('#drawer [data-action="execute-command"], #drawer [data-action="execute-flag"]');
    if (control) control.disabled = true;
    let sent = 0;
    try {
        for (const task of tasks) {
            if (session !== browserClient?.active || !isLive() || JSON.stringify(selection) !== JSON.stringify(state.selection)) throw new Error('连接已改变，后续指令未发送。');
            const result = await api('command', raw ? { raw: task.raw, confirmed: true, selection } : { id: task.id, values: task.values, confirmed: true, selection });
            if (session !== browserClient?.active) return;
            sent++;
            toast(`已提交${tasks.length > 1 ? ` ${sent}/${tasks.length}` : ''}，等待游戏执行回执`, 'info');
            if (tasks.length > 1) {
                const receipt = await waitForReceipt(result.id);
                if (session !== browserClient?.active) return;
                if (receipt.state !== 'success') throw new Error(`第 ${sent} 条${receipt.state === 'error' ? '执行失败' : '状态未知'}，后续操作已停止。`);
            }
        }
        if (state.drawer) closeDrawer();
        if (command?.readOnly) location.hash = 'console';
        if (raw) $('#raw-command').value = '';
    } catch (error) { toast(error.message, 'error'); }
    finally { if (control?.isConnected) control.disabled = false; }
}

function openConnection() {
    if (state.drawer) closeDrawer();
    openAccountDialog({ client: browserClient, selection: state.selection, showDialog, escape, icon, toast,
        onDemo: () => { state.mode = 'demo'; render(); } });
}

function openPalette() {
    setSidebar(false);
    const dialog = $('#dialog');
    if (dialog.open) dialog.close();
    dialog.className = 'palette';
    dialog.innerHTML = `<div class="palette-search">${icon('search')}<input id="palette-input" placeholder="搜索指令、用途或页面…" autocomplete="off" aria-label="搜索全部指令"><button class="icon-btn" data-action="close-dialog" aria-label="关闭搜索">${icon('close')}</button></div><div class="palette-results" id="palette-results"></div><div class="dialog-foot"><span class="kbd-hint">↑ ↓ 选择 · Enter 打开 · Esc 关闭</span></div>`;
    const update = () => {
        const search = $('#palette-input').value.toLowerCase().trim();
        const commands = findCommands(search, 'all', true).slice(0, 18);
        const pages = nav.filter(item => `${item[1]} ${item[3]}`.toLowerCase().includes(search));
        const pageRows = pages.slice(0, 4).map(item => `<button class="palette-item" data-action="palette-page" data-id="${item[0]}"><span>${icon(item[2])} <strong>${item[1]}</strong></span><small>跳转页面 ${icon('arrow')}</small></button>`);
        const commandRows = commands.map(command => `<button class="palette-item palette-command" data-action="palette-command" data-id="${attr(command.id)}">
            <span class="palette-heading"><strong>${escape(command.title)}</strong><code>${escape(command.id)}</code><small>${escape(state.bootstrap.groups[command.group] || command.group)} ${state.favorites.includes(command.id) ? '★' : ''}</small></span>
            <span class="palette-description">${escape(command.description)}</span>
        </button>`);
        $('#palette-results').innerHTML = [...pageRows, ...commandRows].join('') || empty('无匹配结果', '试试命令名或中文关键词。');
    };
    $('#palette-input').addEventListener('input', update);
    update(); dialog.showModal(); syncScrollLock(); $('#palette-input').focus();
    dialog.onkeydown = event => {
        if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
        const items = $$('.palette-item', dialog), current = items.indexOf(document.activeElement);
        if (event.key === 'Enter') { if (document.activeElement === $('#palette-input')) { event.preventDefault(); items[0]?.click(); } return; }
        event.preventDefault(); items[(current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    };
}

function openRoom(name) {
    const room = data()?.rooms.find(room => room.name === name);
    if (!room) return;
    openDrawer(`管理 ${name}`, `${data().shard} / RCL ${room.rcl}`, `${mapSvg(room)}<div class="room-card-data"><div><small>孵化能量</small><strong>${num(room.energyAvailable)}</strong></div><div><small>能量容量</small><strong>${num(room.energyCapacity)}</strong></div><div><small>工地</small><strong>${room.sites}</strong></div></div><div class="drawer-section"><h3>常用操作</h3><div class="toolbar-left">${[['room.mode', '运行模式'], ['room.sign', '控制器签名'], ['layout.auto', '自动建筑'], ['room.setcenter', '布局中心'], ['spawn.role', '孵化 Creep'], ['lab.auto.set', '自动合成'], ['room.setram', '刷墙阈值'], ['room.defendmode', '防御模式']].map(([id, label]) => commandButton(id, label, 'small ghost', { roomName: name })).join('')}</div></div><div class="drawer-section"><h3>房间配置</h3>${jsonBlock(room.config)}</div><div class="drawer-section"><h3>任务池</h3>${table(['任务类型', '数量', '操作'], Object.entries(room.missions).map(([pool, count]) => `<tr><td class="mono">${pool}</td><td class="number">${count}</td><td>${commandButton('clear.mission', '清理', 'small ghost', { roomName: name, type: pool })}</td></tr>`))}</div><div class="drawer-section"><h3>孵化状态</h3>${room.spawns.map(spawn => `<div class="info-pair"><span>${escape(spawn.name)}</span><span>${spawn.spawning ? `${escape(spawn.spawning.name)} · ${spawn.spawning.remaining}/${spawn.spawning.total}` : '空闲'}</span></div>`).join('')}</div><div class="drawer-section"><h3>控制器健康</h3><div class="info-pair"><span>降级倒计时</span><span class="mono">${num(room.ticksToDowngrade)} ticks</span></div><div class="info-pair"><span>Safe Mode</span><span class="mono">${num(room.safeMode)} ticks</span></div></div>`, `${commandButton('room.remove', '移出控制列表', 'ghost', { roomName: name })}${button('查看房间全部数据', 'inspect-room', { id: name, class: 'primary' })}`, 'room');
}

function openAlerts() {
    const d = data(), alerts = [];
    if (state.mode === 'demo') alerts.push('当前为离线演示，所有数据为示例。');
    if (!isLive() && state.mode !== 'demo') alerts.push('游戏控制台未连接。');
    if (d) {
        if (d.cpu.bucket < 2000) alerts.push(`CPU Bucket 告急：${num(d.cpu.bucket)}，建议检查 CPU 热点。`);
        if (d.cpu.used > d.cpu.limit) alerts.push(`CPU 使用 ${num(d.cpu.used, 2)} 超出配额 ${num(d.cpu.limit)}。`);
        for (const room of d.rooms) {
            if (room.hostiles > 0) alerts.push(`${room.name} 存在 ${room.hostiles} 个敌对 Creep。`);
            if (room.energyState === 'LOW' || room.energyState === 'CRITICAL') alerts.push(`${room.name} 能量状态为 ${room.energyState}。`);
            if (room.ticksToDowngrade < 5000) alerts.push(`${room.name} 控制器将在 ${num(room.ticksToDowngrade)} Tick 后降级。`);
        }
    }
    if (state.notice) alerts.push(state.notice);
    showDialog('运行告警', alerts.length ? alerts.map(message => `<div class="alert-card">${escape(message)}</div>`).join('') : empty('当前没有告警', '未发现 CPU、能量、敌对或控制器降级风险。'), button('知道了', 'close-dialog', { class: 'primary' }));
}

function download(filename, content, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copy(text) {
    const active = document.activeElement;
    const selection = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? [active.selectionStart, active.selectionEnd] : null;
    let helper;
    try {
        if (navigator.clipboard?.writeText) {
            try { await navigator.clipboard.writeText(text); toast('已复制到剪贴板'); return; } catch { /* HTTP 局域网 / 权限不足时回退 */ }
        }
        helper = document.createElement('textarea');
        helper.value = text;
        helper.readOnly = true;
        helper.setAttribute('aria-label', '待复制指令');
        Object.assign(helper.style, { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', opacity: '0', fontSize: '16px' });
        ($('#dialog').open ? $('#dialog') : document.body).append(helper);
        helper.focus({ preventScroll: true }); helper.select(); helper.setSelectionRange(0, text.length);
        if (!document.execCommand('copy')) throw new Error('copy unavailable');
        toast('已复制到剪贴板');
    } catch {
        const dialog = showDialog('手动复制指令', `<p>当前浏览器不允许自动复制，请长按下方文本进行复制。</p><textarea class="control copy-fallback" readonly aria-label="手动复制指令">${escape(text)}</textarea>`, button('完成', 'close-dialog', { class: 'primary' }));
        $('textarea', dialog).select();
    } finally {
        helper?.remove();
        if (!$('#dialog').open && active?.isConnected) {
            active.focus({ preventScroll: true });
            if (selection?.[0] != null) active.setSelectionRange(...selection);
        }
    }
}

async function savePreset() {
    let values;
    try { values = readValues(); } catch (error) { $('#command-error').textContent = error.message; return; }
    const id = state.drawer.command.id;
    const dialog = showDialog('保存参数预设', '<div class="form-field"><label for="preset-name">预设名称</label><input id="preset-name" class="field-control" placeholder="例如：主房能量补给" maxlength="60"></div><p>只保存当前参数，不会自动执行操作，也不保存连接凭据。</p>', `${button('取消', 'close-dialog', { class: 'ghost' })}<button class="btn primary" id="preset-save">保存预设</button>`);
    $('#preset-save').addEventListener('click', () => {
        const name = $('#preset-name').value.trim(); if (!name) return;
        const presets = state.presets[id] || [];
        if (presets.length >= 30) { toast('每条命令最多保存 30 个预设', 'error'); return; }
        presets.push({ name, values }); state.presets[id] = presets; store('presets', state.presets);
        dialog.close();
        $('#command-presets')?.insertAdjacentHTML('beforeend', `<option value="${presets.length - 1}">${escape(name)}</option>`);
        toast('参数预设已保存');
    });
}

function attachEvents() {
    document.addEventListener('click', async event => {
        const map = event.target.closest('[data-map]');
        if (map && state.drawer?.kind === 'flag') {
            const svg = $('svg', map), point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
            $('#flag-x').value = Math.max(0, Math.min(49, Math.floor(point.x))); $('#flag-y').value = Math.max(0, Math.min(49, Math.floor(point.y))); updateFlagPreview(); return;
        }
        const element = event.target.closest('[data-action]');
        if (!element || element.disabled) {
            if (event.target.closest('.nav-item')) setSidebar(false);
            return;
        }
        const action = element.dataset.action, id = element.dataset.id;
        try {
            if (action === 'command') { let prefill = {}; try { prefill = JSON.parse(element.dataset.prefill || '{}'); } catch { /* 默认空 */ } openCommand(id, prefill); }
            else if (action === 'flag-template') openFlag(id);
            else if (action === 'room-detail') openRoom(id);
            else if (action === 'connect') openConnection();
            else if (action === 'close-drawer') closeDrawer();
            else if (action === 'close-dialog') $('#dialog').close();
            else if (action === 'palette') openPalette();
            else if (action === 'palette-command') { $('#dialog').close(); openCommand(id); }
            else if (action === 'palette-page') { $('#dialog').close(); location.hash = id; }
            else if (action === 'chart') { state.chart = id; renderMain(); }
            else if (action === 'alerts') openAlerts();
            else if (action === 'menu') setSidebar(!$('#sidebar').classList.contains('open'));
            else if (action === 'command-group') { state.commandGroup = id; renderMain(); }
            else if (action === 'favorite') { state.favorites = state.favorites.includes(id) ? state.favorites.filter(key => key !== id) : [...state.favorites, id]; store('favorites', state.favorites); if (state.page === 'commands') renderMain(); }
            else if (action === 'execute-command') {
                try { await submitTasks(commandTasks(), state.drawer.command); } catch (error) { $('#command-error').textContent = error.message; }
            } else if (action === 'execute-flag') {
                try { const command = commandById('panel.flag.create'), values = flagValues(); await submitTasks([{ id: command.id, values, expression: expression(command, values) }], command); } catch (error) { $('#flag-error').textContent = error.message; }
            } else if (action === 'copy-command') { try { await copy(commandTasks().map(task => task.expression).join('\n')); } catch (error) { $('#command-error').textContent = error.message; } }
            else if (action === 'save-preset') await savePreset();
            else if (action === 'delete-preset') {
                const select = $('#command-presets'); if (select.value === '') return;
                state.presets[state.drawer.command.id].splice(Number(select.value), 1); store('presets', state.presets);
                select.innerHTML = '<option value="">加载参数预设…</option>' + state.presets[state.drawer.command.id].map((preset, index) => `<option value="${index}">${escape(preset.name)}</option>`).join('');
                toast('预设已删除');
            } else if (action === 'inspect-room') { const room = data().rooms.find(room => room.name === id); showDialog(`${id} 快照`, jsonBlock(room), button('关闭', 'close-dialog', { class: 'ghost' })); }
            else if (action === 'disconnect') { await api('disconnect', {}); toast('已断开游戏连接', 'info'); }
            else if (action === 'demo') { if (state.status.state !== 'disconnected') await api('disconnect', {}); state.mode = 'demo'; state.room = 'all'; state.logs = []; state.audit = []; render(); }
            else if (action === 'export') download(`rosmarin-${data().shard}-${data().tick}.json`, JSON.stringify(data(), null, 2));
            else if (action === 'export-logs') download('rosmarin-console.txt', state.logs.map(log => `[${time(log.time)}] [${log.kind}] ${plain(log.text)}`).join('\n'), 'text/plain;charset=utf-8');
            else if (action === 'clear-logs') { state.logs = []; renderMain(); }
            else if (action === 'pause-logs') { state.logPaused = !state.logPaused; renderMain(); }
            else if (action === 'resources-csv') {
                const rooms = roomList(), keys = [...new Set(rooms.flatMap(room => Object.keys(room.inventory)))];
                const csvCell = value => `"${String(value).replace(/"/g, '""')}"`;
                const rows = [['resource', 'total', ...rooms.map(room => room.name)], ...keys.map(key => [key, sum(rooms.map(room => room.inventory[key] || 0)), ...rooms.map(room => room.inventory[key] || 0)])];
                download('rosmarin-resources.csv', '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
            } else if (action === 'export-config') download('rosmarin-panel-config.json', JSON.stringify({ schema: 1, favorites: state.favorites, presets: state.presets }, null, 2));
            else if (action === 'import-config') $('#config-file').click();
        } catch (error) { toast(error.message, 'error'); }
    });
    document.addEventListener('input', event => {
        if (event.target.id === 'command-search') { state.commandSearch = event.target.value; $('#command-results').innerHTML = commandCards(); }
        if (event.target.id === 'resource-search') {
            const input = event.target; state.resourceSearch = input.value; const position = input.selectionStart;
            renderMain(); $('#resource-search').focus(); $('#resource-search').setSelectionRange(position, position);
        }
    });
    const filters = { 'scope-room': 'room', 'chart-range': 'range', 'resource-sort': 'resourceSort', 'flag-category': 'flagCategory', 'log-filter': 'logFilter' };
    document.addEventListener('change', async event => {
        const id = event.target.id;
        if (Object.hasOwn(filters, id)) {
            // 可定制 select 展开时焦点在 option 上；重绘后保持键盘操作位置。
            const focused = event.target.contains(document.activeElement);
            state[filters[id]] = event.target.value;
            renderMain();
            if (focused) document.getElementById(id)?.focus({ preventScroll: true });
        }
        if (id === 'config-file') {
            try {
                const file = event.target.files[0]; if (!file) return;
                if (file.size > 256000) throw new Error('配置文件须小于 256KB');
                const config = JSON.parse(await file.text());
                if (config.schema !== 1 || !Array.isArray(config.favorites) || !config.presets || typeof config.presets !== 'object' || Array.isArray(config.presets)) throw new Error('配置格式无效');
                const presets = {};
                for (const [key, entries] of Object.entries(config.presets)) {
                    if (!commandById(key) || !Array.isArray(entries)) continue;
                    presets[key] = entries.filter(entry => typeof entry.name === 'string' && entry.name.length <= 60 && Array.isArray(entry.values)).slice(0, 30);
                }
                state.favorites = config.favorites.filter(key => typeof key === 'string' && commandById(key));
                state.presets = presets; store('favorites', state.favorites); store('presets', presets); toast('本地配置已导入');
            } catch (error) { toast(error.message, 'error'); }
        }
    });
    document.addEventListener('submit', event => {
        event.preventDefault();
        if (event.target.id === 'raw-command-form') {
            const raw = $('#raw-command').value.trim(); if (!raw) return;
            submitTasks([{ raw }], null, true);
        }
    });
    $('#overlay').addEventListener('click', closeDrawer);
    $('#nav-backdrop').addEventListener('click', () => setSidebar(false));
    $('#dialog').addEventListener('close', syncScrollLock);
    mobileLayout.addEventListener('change', () => setSidebar(false));
    window.visualViewport?.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    syncViewport();
    window.addEventListener('hashchange', () => navigate(location.hash.slice(1)));
    document.addEventListener('keydown', event => {
        if (event.target instanceof HTMLOptionElement) return; // 由原生选择器处理 Esc，保留外层抽屉。
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openPalette(); return; }
        if (event.key === 'Escape' && !$('#dialog').open) { closeDrawer(); setSidebar(false); }
        if (state.drawer && !$('#dialog').open && event.key === 'Tab') {
            const focusable = $$('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)', $('#drawer'));
            const first = focusable[0], last = focusable.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
    });
}

function scrollLogs() { const target = $('#console-output'); if (target) target.scrollTop = target.scrollHeight; }
function refreshNotice() {
    if (state.mode !== 'live' || !state.bootstrap) return;
    const current = $('#main .notice-bar');
    const content = notice();
    if (current) {
        if (current.outerHTML !== content) current.outerHTML = content;
    } else if (content) $('#main .page-heading')?.insertAdjacentHTML('afterend', content);
}

function updateLiveDisplay() {
    renderChrome();
    // 数据刷新不打断用户输入或正在滚动的控制台。
    const editing = document.activeElement?.closest('#main :is(input,textarea,select)');
    if (!editing && state.page !== 'console') renderMain();
    else refreshNotice();
    if (state.page === 'console') {
        for (const control of $$('#raw-command-form textarea, #raw-command-form button')) control.disabled = !isLive();
        $('.console-toolbar .status-dot')?.classList.toggle('live', isLive());
    }
}

function connectEvents() {
    const events = browserClient;
    const on = (name, callback) => events.addEventListener(name, event => {
        try { callback(event.detail); }
        catch { toast('面板事件格式不兼容，请检查 Bot 版本', 'error'); }
    });
    on('status', status => {
        const previous = state.status;
        state.status = status;
        if (status.state === 'disconnected') state.mode = 'demo';
        if (status.selection) { state.selection = status.selection; if (status.state !== 'disconnected') state.mode = 'live'; }
        if (status.state === 'connecting' || status.state === 'disconnected' || previous.readOnly !== status.readOnly) render();
        else updateLiveDisplay();
    });
    on('reset', () => {
        state.snapshot = null; state.history = []; state.logs = []; state.notice = ''; state.selection = null; state.lastSnapshotAt = 0;
        state.room = 'all'; state.audit = []; state.logPaused = false; state.logFilter = 'all';
        $('#toasts').replaceChildren();
        for (const resolve of receiptWaiters.values()) resolve({ state: 'unknown' });
        if (state.drawer) closeDrawer();
        if ($('#confirm-send')) $('#dialog').close();
        if (state.mode === 'live') { renderChrome(); renderMain(); }
    });
    on('snapshot', payload => {
        state.snapshot = payload.snapshot; state.history = payload.history; state.lastSnapshotAt = Date.now();
        if (state.room !== 'all' && !state.snapshot.rooms.some(room => room.name === state.room)) state.room = 'all';
        if (state.mode === 'live') updateLiveDisplay();
    });
    on('freshness', () => { if (state.mode === 'live') updateLiveDisplay(); else renderFooter(); });
    on('notice', payload => {
        state.notice = payload.message;
        if (state.mode === 'live') updateLiveDisplay();
    });
    on('replay', payload => {
        state.logs = payload.logs; state.audit = payload.audit;
        if (state.page === 'console') renderMain();
    });
    on('log', log => {
        state.logs.push(log); if (state.logs.length > 300) state.logs.shift();
        if (state.page === 'console' && !state.logPaused) { $('#console-output').innerHTML = logLines(); scrollLogs(); }
    });
    on('receipt', item => {
        const index = state.audit.findIndex(record => record.id === item.id);
        if (index >= 0) state.audit[index] = item; else state.audit.push(item);
        if (state.audit.length > 100) state.audit.shift();
        if (item.state !== 'pending') {
            receiptWaiters.get(item.id)?.(item);
            toast(`${receiptLabel[item.state] || item.state}：${item.expression.slice(0, 55)}`, item.state === 'success' ? '' : item.state === 'error' ? 'error' : 'info');
        }
        if (state.page === 'console') $('#audit-panel').innerHTML = panel('操作回执', table(['时间', '操作表达式', '状态', '结果'], auditRows()), { subtitle: '失败或未知状态不会自动重试；请以游戏实际状态为准。' });
    });
}

async function init() {
    try {
        const [bootstrap, demo] = await Promise.all([api('bootstrap'), api('demo')]);
        state.bootstrap = bootstrap; state.demo = demo; state.selection = null; state.status = { state: 'disconnected' };
        state.mode = 'demo';
        browserClient = new BrowserClient(bootstrap.commands);
        attachEvents(); render(); connectEvents();
        setInterval(() => { if (state.bootstrap) { renderFooter(); refreshNotice(); } }, 10000);
    } catch (error) {
        $('#main').innerHTML = empty('面板加载失败', error.message, '<button class="btn" data-action="reload">重新加载</button>');
        $('[data-action="reload"]').addEventListener('click', () => location.reload());
    }
}

init();
