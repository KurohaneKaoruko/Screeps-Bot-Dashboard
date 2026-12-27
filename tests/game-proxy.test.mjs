import test from 'node:test';
import assert from 'node:assert/strict';
import { handleGameProxy } from '../shared/game-proxy.js';
import worker from '../worker/index.js';

const origin = 'https://dashboard.example';

function sameOriginHeaders(extra = {}) {
    return {
        Origin: origin,
        'Sec-Fetch-Site': 'same-origin',
        ...extra,
    };
}

function proxyRequest(target, { method = 'GET', headers = sameOriginHeaders(), body } = {}) {
    const query = new URLSearchParams({ target });
    return new Request(origin + '/api/game-proxy?' + query, { method, headers, body });
}

function okResponse(data, headers = {}) {
    return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...headers },
    });
}

test('非代理路径不进入自定义服代理', async () => {
    assert.equal(await handleGameProxy(new Request(origin + '/api/other')), null);
    assert.equal(await handleGameProxy(new Request(origin + '/rosmarin/')), null);
    assert.equal(await handleGameProxy(new Request(origin + '/api/official/auth/me')), null);
});

test('自定义服 GET 转发到目标服务器并透传 Token 轮换', async () => {
    let seen;
    const upstream = async (url, init) => {
        seen = { url, init };
        return okResponse({ _id: '507f1f77bcf86cd799439011' }, {
            'Content-Encoding': 'gzip',
            'Content-Length': '1234',
            'Set-Cookie': 'sid=secret',
            'X-Token': 'rotated-token',
        });
    };
    const response = await handleGameProxy(proxyRequest('https://game.example/prefix/api/auth/me?x=1', {
        headers: sameOriginHeaders({
            'X-Token': 'token-1',
            'X-Username': 'token-1',
            Cookie: 'sid=secret',
        }),
    }), { upstreamFetch: upstream });

    assert.equal(seen.url, 'https://game.example/prefix/api/auth/me?x=1');
    assert.equal(seen.init.method, 'GET');
    assert.equal(seen.init.body, undefined);
    assert.equal(seen.init.headers.get('x-token'), 'token-1');
    assert.equal(seen.init.headers.get('x-username'), 'token-1');
    assert.equal(seen.init.headers.get('accept-encoding'), 'identity');
    assert.equal(seen.init.headers.get('cookie'), null);
    assert.equal(seen.init.headers.get('origin'), null);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { _id: '507f1f77bcf86cd799439011' });
    assert.equal(response.headers.get('x-token'), 'rotated-token');
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-length'), null);
    assert.equal(response.headers.get('set-cookie'), null);
});

test('自定义服 POST 仅允许登录与控制台且校验请求体', async () => {
    const calls = [];
    const upstream = async (url, init) => {
        calls.push({ url, init });
        return okResponse({ ok: true });
    };

    const signin = await handleGameProxy(proxyRequest('https://game.example/api/auth/signin', {
        method: 'POST',
        headers: sameOriginHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: 'a@b.c', password: 'pw' }),
    }), { upstreamFetch: upstream });
    assert.equal(signin.status, 200);
    assert.equal(calls[0].url, 'https://game.example/api/auth/signin');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(calls[0].init.body)), { email: 'a@b.c', password: 'pw' });

    const consoleReply = await handleGameProxy(proxyRequest('https://game.example/api/user/console', {
        method: 'POST',
        headers: sameOriginHeaders({ 'X-Token': 'token', 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expression: 'Game.time', shard: 'shard0' }),
    }), { upstreamFetch: upstream });
    assert.equal(consoleReply.status, 200);
    assert.equal(calls[1].init.headers.get('x-token'), 'token');

    const before = calls.length;
    assert.equal((await handleGameProxy(proxyRequest('https://game.example/api/auth/me', { method: 'POST', headers: sameOriginHeaders({ 'Content-Type': 'application/json' }), body: '{}' }), { upstreamFetch: upstream })).status, 405);
    assert.equal((await handleGameProxy(proxyRequest('https://game.example/api/auth/signin', { method: 'POST', headers: sameOriginHeaders({ 'Content-Type': 'application/json' }), body: 'not-json' }), { upstreamFetch: upstream })).status, 400);
    assert.equal((await handleGameProxy(proxyRequest('https://game.example/api/user/console', {
        method: 'POST',
        headers: sameOriginHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expression: 'x'.repeat(70 * 1024) }),
    }), { upstreamFetch: upstream })).status, 413);
    assert.equal((await handleGameProxy(proxyRequest('https://game.example/api/auth/me', { method: 'PUT', body: '{}' }), { upstreamFetch: upstream })).status, 405);
    assert.equal(calls.length, before);
});

test('自定义服代理只接受白名单接口与公网 HTTPS/HTTP 目标', async () => {
    const upstream = async () => okResponse({ ok: true });
    const allowed = [
        'https://game.example/api/auth/me',
        'https://game.example/api/user/memory?path=Nexus&shard=shard0',
        'https://game.example/api/game/time',
        'https://game.example/api/game/room-objects?room=W1N1&shard=shard0',
        'https://game.example/api/game/room-terrain?room=W1N1&shard=shard0&encoded=1',
        'https://game.example/api/game/market/orders-index?shard=shard0',
        'https://game.example/api/game/market/my-orders?shard=shard0',
        'https://game.example/api/game/market/orders?shard=shard0&resourceType=energy',
    ];
    for (const target of allowed) {
        const response = await handleGameProxy(proxyRequest(target), { upstreamFetch: upstream });
        assert.equal(response.status, 200, target);
    }
    const rejected = [
        'not-a-url',
        'ftp://game.example/api/auth/me',
        'https://user:pass@game.example/api/auth/me',
        'https://game.example/api/auth/me#fragment',
        `${origin}/api/auth/me`,
        'http://localhost:21025/api/auth/me',
        'http://127.0.0.1:21025/api/auth/me',
        'http://10.0.0.5/api/auth/me',
        'http://192.168.1.2/api/auth/me',
        'http://172.16.0.2/api/auth/me',
        'http://169.254.169.254/api/auth/me',
        'https://game.example/api/map-stats',
        'https://game.example/api/game/market/money-history',
        'https://game.example/api/user/memory/extra',
    ];
    for (const target of rejected) {
        const response = await handleGameProxy(proxyRequest(target), { upstreamFetch: upstream });
        assert.notEqual(response.status, 200, target);
    }
    const local = await handleGameProxy(proxyRequest('http://127.0.0.1:21025/api/auth/me'), {
        upstreamFetch: upstream,
        allowPrivateHosts: true,
    });
    assert.equal(local.status, 200);
});

test('自定义服代理拒绝跨站来源并处理异常上游', async () => {
    const upstream = async () => okResponse({ ok: true });
    for (const headers of [
        { Origin: 'https://evil.example' },
        { Origin: 'null' },
        { Referer: 'https://evil.example/page' },
        { 'Sec-Fetch-Site': 'cross-site' },
        { 'Sec-Fetch-Site': 'same-site' },
    ]) {
        const response = await handleGameProxy(proxyRequest('https://game.example/api/auth/me', { headers }), { upstreamFetch: upstream });
        assert.equal(response.status, 403, JSON.stringify(headers));
    }

    const failing = await handleGameProxy(proxyRequest('https://game.example/api/game/time'), {
        upstreamFetch: async () => { throw new Error('network'); },
    });
    assert.equal(failing.status, 502);
    assert.match((await failing.json()).error, /游戏服务器/);

    const redirected = await handleGameProxy(proxyRequest('https://game.example/api/game/time'), {
        upstreamFetch: async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }),
    });
    assert.equal(redirected.status, 502);

    const unauthorized = await handleGameProxy(proxyRequest('https://game.example/api/auth/me'), {
        upstreamFetch: async () => new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(unauthorized.status, 401);
    assert.deepEqual(await unauthorized.json(), { error: 'unauthorized' });
});

test('Worker 将自定义服代理之外的其他请求交给静态资源绑定', async () => {
    const seen = [];
    const env = {
        ASSETS: {
            fetch: async req => {
                seen.push(new URL(req.url).pathname);
                return new Response('asset');
            },
        },
    };
    const response = await worker.fetch(new Request(origin + '/nexus/'), env);
    assert.equal(await response.text(), 'asset');
    assert.deepEqual(seen, ['/nexus/']);

    const previousFetch = globalThis.fetch;
    globalThis.fetch = async url => okResponse({ time: Number(String(url).includes('game.example')) });
    try {
        const proxied = await worker.fetch(proxyRequest('https://game.example/api/game/time'), env);
        assert.deepEqual(await proxied.json(), { time: 1 });
        assert.deepEqual(seen, ['/nexus/']);
    } finally {
        globalThis.fetch = previousFetch;
    }
});
