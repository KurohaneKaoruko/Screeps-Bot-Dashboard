import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, gzipSync } from 'node:zlib';
import { accountStore, normalizeAccount } from '../bots/rosmarin/public/accounts.js';
import { BrowserClient, decodePacket } from '../bots/rosmarin/public/browser-client.js';

const page = { origin: 'https://dashboard.example', href: 'https://dashboard.example/rosmarin/' };
const officialProfile = {
    account: 'Test',
    server: 'https://screeps.com/',
    shard: 'shard3',
    token: 'PRIVATE_TEST_TOKEN',
};

function withStorage(t, entries = new Map()) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
            getItem: key => entries.get(key) ?? null,
            setItem: (key, value) => entries.set(key, value),
            removeItem: key => entries.delete(key),
        },
    });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else delete globalThis.localStorage;
    });
    return entries;
}

test('官方连接不再要求房间或用户 ID，且凭据在持久化前完成校验', t => {
    withStorage(t);
    const account = normalizeAccount({ ...officialProfile, identity: 'W1N1' }, page);
    assert.equal(account.server, 'https://screeps.com');
    assert.equal(account.official, true);
    assert.equal(Object.hasOwn(account, 'identity'), false);
    assert.equal(account.token, 'PRIVATE_TEST_TOKEN');

    for (const invalid of [
        { server: 'https://dashboard.example/rosmarin/' },
        { server: 'https://test@host/path' },
        { server: 'https://host/?token=1' },
        { server: 'http://game.example.org/' },
        { server: 'https://screeps.com', token: '' },
        { server: 'https://screeps.com', token: 'bad token' },
        { shard: 'bad/shard' },
        { account: '' },
        { account: 'a'.repeat(65) },
    ]) {
        assert.throws(() => normalizeAccount({ ...officialProfile, ...invalid }, page));
    }

    const customToken = normalizeAccount({ account: 'Custom', server: 'https://game.example/', shard: 'shard0', token: 'tok' }, page);
    assert.equal(customToken.official, false);
    assert.equal(customToken.server, 'https://game.example');
    const customPassword = normalizeAccount({ account: 'Custom', server: 'https://game.example', shard: 'shard0', email: 'a@b.c', password: 'pw' }, page);
    assert.equal(customPassword.token, undefined);
    assert.equal(customPassword.email, 'a@b.c');
    assert.equal(customPassword.password, 'pw');
    const loopback = normalizeAccount({ account: 'Local', server: 'http://localhost:21025', shard: 'shard0', token: 'tok' }, page);
    assert.equal(loopback.official, false);
});

test('账号存储按部署路径隔离，并能替换与删除', t => {
    const entries = withStorage(t);
    const store = accountStore(page);
    assert.equal(store.key, 'rosmarin.accounts.v1:/rosmarin/');
    const account = normalizeAccount(officialProfile, page);
    store.replace(null, account);
    assert.deepEqual(store.list(), [account]);
    assert.deepEqual(accountStore({ ...page, href: 'https://dashboard.example/nexus/' }).list(), []);
    assert.equal(accountStore({ ...page, href: 'https://dashboard.example/nexus/' }).key, 'rosmarin.accounts.v1:/nexus/');
    store.replace(null, { ...account, token: 'updated' });
    assert.equal(store.list().length, 1);
    assert.equal(store.list()[0].token, 'updated');
    store.replace(account, null);
    assert.equal(entries.size, 0);
    entries.set(store.key, 'invalid JSON');
    assert.deepEqual(store.list(), []);
});

test('浏览器可以解压纯文本、gzip 与 zlib 快照', async () => {
    const object = { shard: 'shard0', tick: 20, name: '快照' };
    const text = JSON.stringify(object);
    assert.deepEqual(await decodePacket(text), object);
    for (const compress of [gzipSync, deflateSync]) {
        assert.deepEqual(await decodePacket('gz:' + compress(text).toString('base64')), object);
    }
    await assert.rejects(decodePacket('gz:invalid'));
});

test('官方请求通过同源代理并更新轮换后的 Token', async t => {
    const previousFetch = globalThis.fetch;
    const fetched = [];
    globalThis.fetch = async (url, init) => {
        fetched.push({ url, init });
        return new Response(JSON.stringify({ _id: '507f1f77bcf86cd799439011' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'X-Token': 'ROTATED' },
        });
    };
    t.after(() => { globalThis.fetch = previousFetch; });

    const client = new BrowserClient([]);
    const official = {
        official: true,
        token: 'TOKEN',
        selection: { server: 'https://screeps.com', account: 'Test', shard: 'shard3' },
        abort: new AbortController(),
        pending: new Map(),
        history: [],
    };
    client.active = official;
    const me = await client.request(official, 'auth/me');
    assert.equal(me._id, '507f1f77bcf86cd799439011');
    assert.equal(official.token, 'ROTATED');
    assert.equal(fetched[0].url, '/api/official/auth/me');
    assert.equal(fetched[0].init.method, 'GET');
    assert.equal(fetched[0].init.headers['X-Token'], 'TOKEN');
    assert.equal(fetched[0].init.headers['X-Username'], 'TOKEN');
    assert.equal(fetched[0].init.credentials, 'omit');
    assert.equal(fetched[0].init.redirect, 'error');

    const custom = {
        official: false,
        token: 'CUSTOM_TOKEN',
        selection: { server: 'https://game.example', account: 'Custom', shard: 'shard0' },
        abort: new AbortController(),
        pending: new Map(),
        history: [],
    };
    client.active = custom;
    await client.request(custom, 'user/memory?path=dashboard&shard=shard0');
    assert.equal(fetched[1].url, '/api/game-proxy?target=' + encodeURIComponent('https://game.example/api/user/memory?path=dashboard&shard=shard0'));
    client.active = null;

    globalThis.fetch = async () => { throw new Error('network'); };
    client.active = official;
    await assert.rejects(client.request(official, 'auth/me'), /无法读取官方服接口/);
    globalThis.fetch = async () => new Response('{}', { status: 500 });
    await assert.rejects(client.request(official, 'auth/me'), /HTTP 500/);
    client.active = null;
});

test('官方连接自动读取用户 ID 并订阅控制台与 Memory 流', async t => {
    const previousFetch = globalThis.fetch;
    const previousSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
    const fetched = [];
    globalThis.fetch = async (url, init) => {
        fetched.push({ url, init });
        if (String(url) === '/api/official/auth/me') {
            return new Response(JSON.stringify({ _id: '507f1f77bcf86cd799439011' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json', 'X-Token': 'TOKEN2' },
            });
        }
        if (String(url).startsWith('/api/official/user/memory?path=dashboard&shard=shard3')) {
            return new Response(JSON.stringify({ data: JSON.stringify({ schema: 1 }) }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        throw new Error('unexpected fetch ' + url);
    };
    const sockets = [];
    class FakeSocket {
        constructor(url) {
            this.url = url;
            this.sent = [];
            this.closed = false;
            this.onopen = null;
            this.onmessage = null;
            this.onerror = null;
            this.onclose = null;
            sockets.push(this);
        }
        send(line) { this.sent.push(line); }
        close() {
            if (this.closed) return;
            this.closed = true;
            queueMicrotask(() => this.onclose?.());
        }
    }
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeSocket });
    t.after(() => {
        globalThis.fetch = previousFetch;
        if (previousSocket) Object.defineProperty(globalThis, 'WebSocket', previousSocket);
        else delete globalThis.WebSocket;
    });

    const client = new BrowserClient([]);
    const snapshots = [];
    const statuses = [];
    client.addEventListener('snapshot', event => snapshots.push(event.detail.snapshot));
    client.addEventListener('status', event => statuses.push(event.detail.state));

    const connecting = client.connect(normalizeAccount(officialProfile, page));
    for (let i = 0; i < 50 && !sockets.length; i++) await new Promise(setImmediate);
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].url, '/api/official/auth/me');
    assert.equal(fetched[0].init.headers['X-Token'], 'PRIVATE_TEST_TOKEN');
    assert.equal(sockets.length, 1);
    const socket = sockets[0];
    assert.match(socket.url, /^wss:\/\/screeps\.com\/socket\/\d+\/[0-9a-f]+\/websocket$/);

    socket.onopen();
    assert.equal(socket.sent[0], JSON.stringify(['auth TOKEN2']));
    socket.onmessage({ data: 'a' + JSON.stringify(['auth ok TOKEN3']) });
    await connecting;
    for (let i = 0; i < 20 && socket.sent.length < 3; i++) await new Promise(setImmediate);
    assert.equal(client.active.token, 'TOKEN3');
    assert.deepEqual(socket.sent.slice(1), [
        JSON.stringify(['subscribe user:507f1f77bcf86cd799439011/console']),
        JSON.stringify(['subscribe user:507f1f77bcf86cd799439011/memory/shard3/dashboardStream']),
    ]);

    const snapshot = {
        schema: 1, tick: 42, shard: 'shard3', rooms: [],
        cpu: { used: 1 }, roles: {}, gcl: { level: 1 }, gpl: { level: 0 },
    };
    socket.onmessage({
        data: 'a' + JSON.stringify([['user:507f1f77bcf86cd799439011/memory/shard3/dashboardStream', JSON.stringify(snapshot)]]),
    });
    for (let i = 0; i < 20 && !snapshots.length; i++) await new Promise(setImmediate);
    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0].tick, 42);
    assert.equal(client.active.connected, true);
    await assert.rejects(client.command({ selection: client.active.selection, id: 'x' }), /不支持直接发送指令/);

    client.disconnect();
    assert.equal(client.active, null);
    assert.equal(statuses.at(0), 'connecting');
    assert.ok(statuses.includes('connected'));
    assert.equal(statuses.at(-1), 'disconnected');
});

test('WebSocket 连接失败会释放会话', async t => {
    const previousFetch = globalThis.fetch;
    const previousSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
    let socket;
    globalThis.fetch = async () => new Response(JSON.stringify({ _id: 'u1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
    class FakeSocket {
        constructor() {
            socket = this;
            this.onopen = this.onmessage = this.onerror = this.onclose = null;
        }
        send() { assert.fail('failed socket must not send credentials'); }
        close() { queueMicrotask(() => this.onclose?.()); }
    }
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeSocket });
    t.after(() => {
        globalThis.fetch = previousFetch;
        if (previousSocket) Object.defineProperty(globalThis, 'WebSocket', previousSocket);
        else delete globalThis.WebSocket;
    });

    const client = new BrowserClient([]);
    const failed = client.connect(normalizeAccount(officialProfile, page));
    for (let i = 0; i < 50 && !socket; i++) await new Promise(setImmediate);
    socket.onerror(new Error('network unavailable'));
    await assert.rejects(failed, /WebSocket/);
    assert.equal(client.active, null);
});
