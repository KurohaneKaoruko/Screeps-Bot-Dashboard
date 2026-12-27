import test from 'node:test';
import assert from 'node:assert/strict';
import { officialServer, profileStore, serverBase, shardName } from '../bots/nexus/profiles.js';
import { createBrowserClient, gameRequest } from '../bots/nexus/browserClient.js';

function memoryStorage() {
    const values = new Map();
    return {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key),
        dump: () => new Map(values),
    };
}

function fakeWindow(href) {
    const page = new URL(href);
    return {
        location: { href: page.href, protocol: page.protocol, reload() {} },
        localStorage: memoryStorage(),
        sessionStorage: memoryStorage(),
        addEventListener() {},
    };
}

test('服务器地址、分片与官方服标识校验', () => {
    assert.equal(serverBase('https://screeps.com/', 'https:'), officialServer);
    assert.equal(serverBase(' https://game.example/path/ ', 'https:'), 'https://game.example/path');
    assert.equal(serverBase('http://localhost:21025', 'http:'), 'http://localhost:21025');
    for (const invalid of [
        'screeps.com', 'ftp://screeps.com', 'https://user:pass@host', 'https://host/?a=1',
        'https://host/#x', 'https://host\\path',
    ]) {
        assert.throws(() => serverBase(invalid, 'https:'), invalid);
    }
    assert.throws(() => serverBase('http://game.example', 'https:'), /HTTPS 页面无法连接 HTTP/);
    assert.equal(shardName(' shard3 '), 'shard3');
    assert.throws(() => shardName('shard/3'));
    assert.throws(() => shardName(''));
});

test('连接存储按部署路径隔离并可轮换 Token', () => {
    const win = fakeWindow('https://dashboard.example/nexus/');
    const store = profileStore(win);
    assert.equal(store.key, 'nexus.dashboard.v1:/nexus/');
    const row = {
        id: '0123456789abcdef01234567',
        account: 'Test',
        userId: '507f1f77bcf86cd799439011',
        base: officialServer,
        shard: 'shard3',
        token: 'token-1',
        sharded: true,
    };
    store.put(row);
    assert.deepEqual(store.list(), [{ id: row.id, account: row.account, base: row.base, shard: row.shard }]);
    assert.equal(store.get(row.id).token, 'token-1');
    store.rotate(row.id, 'wrong', 'token-x');
    assert.equal(store.get(row.id).token, 'token-1');
    store.rotate(row.id, 'token-1', 'token-2');
    assert.equal(store.get(row.id).token, 'token-2');
    store.select(row.id);
    assert.equal(store.selected(), row.id);
    store.select(null);
    assert.equal(store.selected(), null);

    const other = profileStore(fakeWindow('https://dashboard.example/rosmarin/'));
    assert.equal(other.key, 'nexus.dashboard.v1:/rosmarin/');
    assert.deepEqual(other.list(), []);

    store.put({ ...row, token: 'replacement' });
    assert.equal(store.list().length, 1);
    assert.equal(store.get(row.id).token, 'replacement');
    store.remove(row.id);
    assert.deepEqual(store.list(), []);
    assert.equal(win.localStorage.getItem(store.key), null);
});

test('gameRequest 对官方服与自定义服都走同源代理并轮换 Token', async t => {
    const previousFetch = globalThis.fetch;
    const calls = [];
    let nextResponse = () => new Response(JSON.stringify({ _id: 'u1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Token': 'rotated' },
    });
    globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return nextResponse(url, init);
    };
    t.after(() => { globalThis.fetch = previousFetch; });

    const official = { base: officialServer, token: 'TOKEN', abort: new AbortController(), shard: 'shard3' };
    assert.deepEqual(await gameRequest(official, '/api/auth/me'), { _id: 'u1' });
    assert.equal(calls[0].url, '/api/official/auth/me');
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].init.headers['X-Token'], 'TOKEN');
    assert.equal(calls[0].init.headers['X-Username'], 'TOKEN');
    assert.equal(calls[0].init.cache, 'no-store');
    assert.equal(calls[0].init.credentials, 'omit');
    assert.equal(calls[0].init.redirect, 'error');
    assert.equal(official.token, 'rotated');

    nextResponse = () => new Response(JSON.stringify({ token: 'signin-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Token': 'should-not-rotate' },
    });
    const signinTarget = { base: officialServer, token: '', abort: new AbortController() };
    assert.deepEqual(
        await gameRequest(signinTarget, '/api/auth/signin', { email: 'a@b.c', password: 'pw' }, true),
        { token: 'signin-token' },
    );
    assert.equal(calls[1].url, '/api/official/auth/signin');
    assert.equal(calls[1].init.method, 'POST');
    assert.equal(calls[1].init.headers['X-Token'], undefined);
    assert.equal(JSON.parse(calls[1].init.body).email, 'a@b.c');
    assert.equal(signinTarget.token, '');

    nextResponse = () => new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
    const custom = { base: 'https://game.example', token: 'CUSTOM', abort: new AbortController() };
    assert.deepEqual(await gameRequest(custom, '/api/user/console', { expression: '1' }), { ok: true });
    assert.equal(calls[2].url, '/api/game-proxy?target=' + encodeURIComponent('https://game.example/api/user/console'));
    assert.equal(calls[2].init.method, 'POST');
    assert.equal(calls[2].init.headers['X-Token'], 'CUSTOM');
});

test('gameRequest 处理认证失败、异常响应与网络错误', async t => {
    const previousFetch = globalThis.fetch;
    t.after(() => { globalThis.fetch = previousFetch; });

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    const official = { base: officialServer, token: 'bad', abort: new AbortController() };
    await assert.rejects(gameRequest(official, '/api/auth/me'), error => error.status === 401 && /登录未通过/.test(error.message));

    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'invalid room' }), { status: 404 });
    await assert.rejects(gameRequest(official, '/api/game/room-objects?room=W1N1&shard=shard3'), error => {
        return error.invalidRoom === true && /HTTP 404/.test(error.message);
    });

    globalThis.fetch = async () => new Response('{}', { status: 500 });
    await assert.rejects(gameRequest(official, '/api/auth/me'), /HTTP 500/);

    globalThis.fetch = async () => { throw new TypeError('network'); };
    await assert.rejects(gameRequest(official, '/api/auth/me'), /无法读取官方服接口/);
    const custom = { base: 'https://game.example', token: 't', abort: new AbortController() };
    await assert.rejects(gameRequest(custom, '/api/auth/me'), /无法连接游戏服务器/);

    const aborted = new AbortController();
    aborted.abort();
    globalThis.fetch = async () => { throw new DOMException('aborted', 'AbortError'); };
    await assert.rejects(gameRequest({ base: officialServer, token: 't', abort: aborted }, '/api/auth/me'), /连接已更换/);
});

test('Nexus 浏览器客户端为纯浏览器模式，官方连接走代理并直连 WebSocket', async t => {
    const win = fakeWindow('https://dashboard.example/nexus/');
    const client = createBrowserClient(win);
    assert.equal((await client.request('/api/config')).browser, true);
    assert.deepEqual(await client.request('/api/connections'), { connections: [] });
    const initial = await client.request('/api/dashboard');
    assert.equal(initial.config.connected, false);
    assert.equal(initial.config.canControl, true);
    assert.equal(initial.data, undefined);

    const previousFetch = globalThis.fetch;
    const previousSocket = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
    const fetched = [];
    const sockets = [];
    globalThis.fetch = async (url, init) => {
        fetched.push({ url, init });
        if (String(url) === '/api/official/auth/me') {
            return new Response(JSON.stringify({ _id: '507f1f77bcf86cd799439011', username: 'Tester' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        throw new Error('unexpected fetch ' + url);
    };
    class FakeSocket {
        constructor(url) {
            this.url = url;
            this.sent = [];
            this.readyState = 0;
            this.listeners = new Map();
            sockets.push(this);
        }
        addEventListener(name, callback) { this.listeners.set(name, callback); }
        send(data) { this.sent.push(data); }
        close() { this.readyState = 3; }
    }
    Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeSocket });
    t.after(() => {
        globalThis.fetch = previousFetch;
        if (previousSocket) Object.defineProperty(globalThis, 'WebSocket', previousSocket);
        else delete globalThis.WebSocket;
    });

    await client.request('/api/connect', {
        method: 'POST',
        body: JSON.stringify({ base: officialServer, shard: 'shard3', method: 'token', token: 'PRIVATE_TOKEN', sharded: 'on' }),
    });
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].url, '/api/official/auth/me');
    assert.equal(fetched[0].init.headers['X-Token'], 'PRIVATE_TOKEN');
    assert.equal(sockets.length, 1);
    assert.match(sockets[0].url, /^wss:\/\/screeps\.com\/socket\/\d+\/[0-9a-f]+\/websocket$/);

    sockets[0].readyState = 1;
    sockets[0].listeners.get('open')();
    assert.equal(sockets[0].sent[0], JSON.stringify(['auth PRIVATE_TOKEN']));

    const config = await client.request('/api/config');
    assert.equal(config.connected, true);
    assert.equal(config.server, officialServer);
    assert.equal(config.account, 'Tester');
    assert.equal(config.shard, 'shard3');

    await client.request('/api/disconnect', { method: 'POST', body: '{}' });
    assert.equal((await client.request('/api/config')).connected, false);
    assert.equal(sockets[0].readyState, 3);
});
