import test from 'node:test';
import assert from 'node:assert/strict';
import { handleOfficialProxy } from '../shared/official-proxy.js';
import worker from '../worker/index.js';

const origin = 'https://dashboard.example';

function sameOriginHeaders(extra = {}) {
    return {
        Origin: origin,
        'Sec-Fetch-Site': 'same-origin',
        ...extra,
    };
}

function request(path, { method = 'GET', headers = sameOriginHeaders(), body } = {}) {
    return new Request(origin + path, {
        method,
        headers,
        body,
    });
}

function okResponse(data, headers = {}) {
    return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ...headers },
    });
}

test('非官方路径不进入代理', async () => {
    assert.equal(await handleOfficialProxy(new Request(origin + '/api/other')), null);
    assert.equal(await handleOfficialProxy(new Request(origin + '/rosmarin/')), null);
    assert.equal(await handleOfficialProxy(new Request(origin + '/api/official/../user/memory')), null);
});

test('GET 请求转发白名单端点，剥离上游压缩与敏感响应头并透传 Token 轮换', async () => {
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
    const response = await handleOfficialProxy(request('/api/official/auth/me?x=1', {
        headers: sameOriginHeaders({
            'X-Token': 'token-1',
            'X-Username': 'token-1',
            Cookie: 'sid=secret',
        }),
    }), { upstreamFetch: upstream });

    assert.equal(seen.url, 'https://screeps.com/api/auth/me?x=1');
    assert.equal(seen.init.method, 'GET');
    assert.equal(seen.init.body, undefined);
    assert.equal(seen.init.headers.get('x-token'), 'token-1');
    assert.equal(seen.init.headers.get('x-username'), 'token-1');
    assert.equal(seen.init.headers.get('accept-encoding'), 'identity');
    assert.equal(seen.init.headers.get('cookie'), null);
    assert.equal(seen.init.headers.get('origin'), null);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { _id: '507f1f77bcf86cd799439011' });
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.equal(response.headers.get('x-token'), 'rotated-token');
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-length'), null);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('POST 仅允许登录与控制台，校验 JSON 与请求体大小', async () => {
    const calls = [];
    const upstream = async (url, init) => {
        calls.push({ url, init });
        return okResponse({ ok: true });
    };

    const signin = await handleOfficialProxy(request('/api/official/auth/signin', {
        method: 'POST',
        headers: sameOriginHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: 'a@b.c', password: 'pw' }),
    }), { upstreamFetch: upstream });
    assert.equal(signin.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://screeps.com/api/auth/signin');
    assert.equal(calls[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(calls[0].init.body)), { email: 'a@b.c', password: 'pw' });
    assert.equal(calls[0].init.headers.get('content-type'), 'application/json');

    const consoleReply = await handleOfficialProxy(request('/api/official/user/console', {
        method: 'POST',
        headers: sameOriginHeaders({ 'X-Token': 'token', 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expression: 'Game.time', shard: 'shard3' }),
    }), { upstreamFetch: upstream });
    assert.equal(consoleReply.status, 200);
    assert.equal(calls[1].url, 'https://screeps.com/api/user/console');
    assert.equal(calls[1].init.headers.get('x-token'), 'token');

    const before = calls.length;
    assert.equal((await handleOfficialProxy(request('/api/official/auth/signin'), { upstreamFetch: upstream })).status, 405);
    assert.equal((await handleOfficialProxy(request('/api/official/auth/me', { method: 'POST', body: '{}' }), { upstreamFetch: upstream })).status, 405);
    assert.equal((await handleOfficialProxy(request('/api/official/user/memory', { method: 'POST', body: '{}' }), { upstreamFetch: upstream })).status, 405);
    assert.equal((await handleOfficialProxy(request('/api/official/auth/signin', {
        method: 'POST', headers: sameOriginHeaders({ 'Content-Type': 'application/json' }), body: 'not-json',
    }), { upstreamFetch: upstream })).status, 400);
    assert.equal((await handleOfficialProxy(request('/api/official/user/console', {
        method: 'POST',
        headers: sameOriginHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expression: 'x'.repeat(70 * 1024) }),
    }), { upstreamFetch: upstream })).status, 413);
    assert.equal(calls.length, before);
});

test('路径白名单覆盖实际端点并拒绝其他接口与方法', async () => {
    const upstream = async () => okResponse({ ok: true });
    const allowedGet = [
        'auth/me', 'user/memory?path=dashboard&shard=shard3',
        'game/time', 'game/room-objects?room=W1N1&shard=shard3',
        'game/room-terrain?room=W1N1&shard=shard3&encoded=1',
        'game/market/orders-index?shard=shard3',
        'game/market/my-orders?shard=shard3',
        'game/market/orders?shard=shard3&resourceType=energy',
    ];
    for (const path of allowedGet) {
        const response = await handleOfficialProxy(request('/api/official/' + path), { upstreamFetch: upstream });
        assert.equal(response.status, 200, path);
    }
    for (const path of [
        'game/market/money-history', 'game/map-stats', 'auth/me/extra',
        'game/room-terrain/../user/memory', 'auth%2fme',
    ]) {
        const response = await handleOfficialProxy(request('/api/official/' + path), { upstreamFetch: upstream });
        assert.notEqual(response.status, 200, path);
    }
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
        const response = await handleOfficialProxy(request('/api/official/auth/me', { method, body: method === 'DELETE' ? undefined : '{}' }), { upstreamFetch: upstream });
        assert.equal(response.status, 405, method);
    }
});

test('拒绝跨站来源、非法凭据与异常上游', async () => {
    const upstream = async () => okResponse({ ok: true });
    const rejected = [
        request('/api/official/auth/me', { headers: { Origin: 'https://evil.example' } }),
        request('/api/official/auth/me', { headers: { Origin: 'null' } }),
        request('/api/official/auth/me', { headers: { Referer: 'https://evil.example/page' } }),
        request('/api/official/auth/me', { headers: { 'Sec-Fetch-Site': 'cross-site' } }),
        request('/api/official/auth/me', { headers: { 'Sec-Fetch-Site': 'same-site' } }),
        request('/api/official/user/console', {
            method: 'POST',
            headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
            body: '{}',
        }),
    ];
    for (const item of rejected) {
        const response = await handleOfficialProxy(item, { upstreamFetch: upstream });
        assert.equal(response.status, 403);
    }

    const failing = await handleOfficialProxy(request('/api/official/game/time'), {
        upstreamFetch: async () => { throw new Error('network'); },
    });
    assert.equal(failing.status, 502);
    assert.match((await failing.json()).error, /官方服务器/);

    const redirected = await handleOfficialProxy(request('/api/official/game/time'), {
        upstreamFetch: async () => new Response(null, { status: 302, headers: { Location: 'https://evil.example' } }),
    });
    assert.equal(redirected.status, 502);

    const unauthorized = await handleOfficialProxy(request('/api/official/auth/me'), {
        upstreamFetch: async () => new Response(JSON.stringify({ error: 'unauthorized' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.equal(unauthorized.status, 401);
    assert.deepEqual(await unauthorized.json(), { error: 'unauthorized' });
});

test('Worker 将非代理请求交给静态资源绑定', async () => {
    const seen = [];
    const env = {
        ASSETS: {
            fetch: async req => {
                seen.push(new URL(req.url).pathname);
                return new Response('asset');
            },
        },
    };
    const response = await worker.fetch(new Request(origin + '/rosmarin/'), env);
    assert.equal(await response.text(), 'asset');
    assert.deepEqual(seen, ['/rosmarin/']);

    const previousFetch = globalThis.fetch;
    globalThis.fetch = async () => okResponse({ time: 123 });
    try {
        const proxied = await worker.fetch(new Request(origin + '/api/official/game/time', { headers: sameOriginHeaders() }), env);
        assert.deepEqual(await proxied.json(), { time: 123 });
        assert.deepEqual(seen, ['/rosmarin/']);
    } finally {
        globalThis.fetch = previousFetch;
    }
});
