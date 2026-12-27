import test from 'node:test';
import assert from 'node:assert/strict';

class FakeElement {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.dataset = {};
        this.attributes = new Map();
        this.children = [];
        this.parent = null;
        this.hidden = false;
        this.className = '';
        this.textContent = '';
        this.src = '';
        this.title = '';
        this._classes = new Set();
        this.style = {
            values: {},
            setProperty: (name, value) => { this.style.values[name] = value; },
        };
        this.listeners = new Map();
        this.classList = {
            add: (...names) => { for (const name of names) this._classes.add(name); },
            remove: (...names) => { for (const name of names) this._classes.delete(name); },
            toggle: (name, force) => {
                const on = force === undefined ? !this._classes.has(name) : !!force;
                if (on) this._classes.add(name);
                else this._classes.delete(name);
                return on;
            },
            contains: name => this._classes.has(name),
        };
    }
    append(...nodes) {
        for (const node of nodes) {
            node.parent = this;
            this.children.push(node);
        }
    }
    remove() {
        if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    addEventListener(name, callback) {
        if (!this.listeners.has(name)) this.listeners.set(name, []);
        this.listeners.get(name).push(callback);
    }
    dispatch(name, event = {}) {
        for (const callback of this.listeners.get(name) ?? []) callback(event);
    }
}

function setupDom({ hash = '', saved = null } = {}) {
    const previous = {};
    const keys = ['document', 'window', 'location', 'history', 'localStorage'];
    for (const key of keys) previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);

    const switchEl = new FakeElement('nav');
    const framesEl = new FakeElement('div');
    const metaEl = new FakeElement('div');
    const document = {
        title: '',
        documentElement: new FakeElement('html'),
        querySelector(selector) {
            return { '#bot-switch': switchEl, '#frames': framesEl, '#active-meta': metaEl }[selector] ?? null;
        },
        createElement(tag) { return new FakeElement(tag); },
    };
    const windowListeners = new Map();
    const window = {
        addEventListener(name, callback) {
            if (!windowListeners.has(name)) windowListeners.set(name, []);
            windowListeners.get(name).push(callback);
        },
        dispatch(name, event = {}) {
            for (const callback of windowListeners.get(name) ?? []) callback(event);
        },
    };
    const location = { hash };
    const history = {
        replaceState(state, title, url) {
            if (typeof url === 'string' && url.startsWith('#')) location.hash = url;
        },
    };
    const entries = new Map();
    if (saved) entries.set('dashboard.bot.v1', saved);
    const localStorage = {
        getItem: key => entries.get(key) ?? null,
        setItem: (key, value) => entries.set(key, String(value)),
        removeItem: key => entries.delete(key),
    };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
    Object.defineProperty(globalThis, 'location', { configurable: true, value: location });
    Object.defineProperty(globalThis, 'history', { configurable: true, value: history });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
    return {
        document, window, location, history, localStorage, entries,
        switchEl, framesEl, metaEl,
        restore() {
            for (const key of keys) {
                if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
                else delete globalThis[key];
            }
        },
    };
}

test('外壳懒加载并保留各 Bot iframe，切换状态同步到 hash 与本地存储', async t => {
    const dom = setupDom();
    t.after(() => dom.restore());
    await import('../shell/app.js?case=default');

    assert.equal(dom.framesEl.children.length, 1);
    const rosmarinSlot = dom.framesEl.children[0];
    assert.equal(rosmarinSlot.dataset.bot, 'rosmarin');
    assert.equal(rosmarinSlot.hidden, false);
    assert.equal(rosmarinSlot.children.at(-1).src, '/rosmarin/');
    assert.equal(dom.location.hash, '#rosmarin');
    assert.equal(dom.entries.get('dashboard.bot.v1'), 'rosmarin');
    assert.equal(dom.document.title, 'Rosmarin · Screeps Bot Dashboard');
    assert.equal(dom.switchEl.children.length, 2);
    assert.deepEqual(dom.switchEl.children.map(button => button.dataset.bot), ['rosmarin', 'nexus']);
    assert.equal(dom.switchEl.children[0].getAttribute('aria-pressed'), 'true');
    assert.equal(dom.switchEl.children[1].getAttribute('aria-pressed'), 'false');

    // 点击 Nexus 时按需创建第二个 iframe，已有 iframe 留在 DOM 中保留连接。
    dom.switchEl.children[1].dispatch('click');
    assert.equal(dom.framesEl.children.length, 2);
    const nexusSlot = dom.framesEl.children[1];
    assert.equal(nexusSlot.dataset.bot, 'nexus');
    assert.equal(nexusSlot.children.at(-1).src, '/nexus/');
    assert.equal(nexusSlot.hidden, false);
    assert.equal(rosmarinSlot.hidden, true);
    assert.equal(dom.location.hash, '#nexus');
    assert.equal(dom.entries.get('dashboard.bot.v1'), 'nexus');
    assert.equal(dom.document.title, 'Nexus · Screeps Bot Dashboard');
    assert.equal(dom.document.documentElement.style.values['--accent'], '#78a5ff');
    assert.equal(dom.switchEl.children[1].getAttribute('aria-pressed'), 'true');

    // 浏览器前进/后退触发的 hashchange 复用已有 iframe。
    dom.location.hash = '#rosmarin';
    dom.window.dispatch('hashchange');
    assert.equal(dom.framesEl.children.length, 2);
    assert.equal(rosmarinSlot.hidden, false);
    assert.equal(nexusSlot.hidden, true);
    assert.equal(dom.entries.get('dashboard.bot.v1'), 'rosmarin');
    assert.equal(dom.document.title, 'Rosmarin · Screeps Bot Dashboard');

    // iframe 加载完成后移除加载遮罩。
    const [loading, frame] = rosmarinSlot.children;
    assert.equal(loading.className, 'frame-loading');
    frame.dispatch('load');
    assert.equal(rosmarinSlot.classList.contains('ready'), true);
    assert.equal(rosmarinSlot.children.length, 1);

    // Alt+数字快捷键切换。
    dom.window.dispatch('keydown', {
        altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, key: '2',
        preventDefault() { this.defaultPrevented = true; },
    });
    assert.equal(dom.entries.get('dashboard.bot.v1'), 'nexus');
    assert.equal(nexusSlot.hidden, false);
});

test('外壳在无 hash 时恢复上次选择，并在无效 hash 时回退到首个 Bot', async t => {
    const saved = setupDom({ saved: 'nexus' });
    t.after(() => saved.restore());
    await import('../shell/app.js?case=saved');
    assert.equal(saved.framesEl.children.length, 1);
    assert.equal(saved.framesEl.children[0].dataset.bot, 'nexus');
    assert.equal(saved.location.hash, '#nexus');

    saved.restore();
    const invalid = setupDom({ hash: '#unknown' });
    t.after(() => invalid.restore());
    await import('../shell/app.js?case=invalid');
    assert.equal(invalid.framesEl.children.length, 1);
    assert.equal(invalid.framesEl.children[0].dataset.bot, 'rosmarin');
    assert.equal(invalid.location.hash, '#rosmarin');
});
