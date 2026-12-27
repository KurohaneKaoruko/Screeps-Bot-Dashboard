import { bots } from './bots.js';

const STORAGE_KEY = 'dashboard.bot.v1';
const switchEl = document.querySelector('#bot-switch');
const framesEl = document.querySelector('#frames');
const metaEl = document.querySelector('#active-meta');
const buttonByBot = new Map();
const frameByBot = new Map();

function botFromHash() {
    if (!location.hash) return null;
    let id;
    try { id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]); }
    catch { return null; }
    return bots.find(bot => bot.id === id) ?? null;
}

function savedBot() {
    try {
        const id = localStorage.getItem(STORAGE_KEY);
        return bots.find(bot => bot.id === id) ?? null;
    } catch { return null; }
}

function saveBot(id) {
    try { localStorage.setItem(STORAGE_KEY, id); } catch { /* 隐私模式仍可切换 */ }
}

function createFrame(bot) {
    const slot = document.createElement('div');
    slot.className = 'frame-slot';
    slot.dataset.bot = bot.id;
    slot.hidden = true;

    const loading = document.createElement('div');
    loading.className = 'frame-loading';
    const spinner = document.createElement('span');
    spinner.className = 'spinner';
    const label = document.createElement('span');
    label.textContent = `正在载入 ${bot.name}…`;
    loading.append(spinner, label);

    const frame = document.createElement('iframe');
    frame.src = bot.path;
    frame.title = `${bot.name} · ${bot.subtitle}`;
    frame.setAttribute('allow', 'clipboard-read; clipboard-write');
    frame.addEventListener('load', () => {
        slot.classList.add('ready');
        loading.remove();
    });
    slot.append(loading, frame);
    framesEl.append(slot);
    return { slot, frame };
}

function activate(id, { syncHash = true } = {}) {
    const bot = bots.find(item => item.id === id) ?? bots[0];
    if (!bot) return;
    if (syncHash && location.hash !== '#' + bot.id) {
        history.replaceState(null, '', '#' + bot.id);
    }
    saveBot(bot.id);
    for (const [botId, entry] of frameByBot) entry.slot.hidden = botId !== bot.id;
    const activeFrame = frameByBot.get(bot.id) ?? createFrame(bot);
    frameByBot.set(bot.id, activeFrame);
    activeFrame.slot.hidden = false;
    for (const [botId, button] of buttonByBot) {
        const selected = botId === bot.id;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
    }
    document.documentElement.style.setProperty('--accent', bot.accent);
    document.title = `${bot.name} · Screeps Bot Dashboard`;
    metaEl.textContent = bot.description;
}

for (const bot of bots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bot-tab';
    button.dataset.bot = bot.id;
    button.style.setProperty('--tab-accent', bot.accent);
    button.setAttribute('aria-pressed', 'false');

    const dot = document.createElement('span');
    dot.className = 'tab-dot';
    const text = document.createElement('span');
    text.className = 'tab-text';
    const name = document.createElement('strong');
    name.textContent = bot.name;
    const subtitle = document.createElement('small');
    subtitle.textContent = bot.subtitle;
    text.append(name, subtitle);
    button.append(dot, text);
    button.addEventListener('click', () => activate(bot.id));
    switchEl.append(button);
    buttonByBot.set(bot.id, button);
}

window.addEventListener('hashchange', () => {
    const bot = botFromHash();
    if (bot) activate(bot.id, { syncHash: false });
});

window.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < bots.length) {
        event.preventDefault();
        activate(bots[index].id);
    }
});

activate((botFromHash() ?? savedBot() ?? bots[0]).id);
