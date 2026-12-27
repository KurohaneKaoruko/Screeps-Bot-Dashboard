import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/official/[[path]].js';
import { onRequest as onGameRequest } from '../functions/api/game-proxy.js';

const origin = 'https://dashboard.example';

test('Pages Functions 复用同源官方代理并支持上下文回退', async t => {
    const previousFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ time: 12345 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'X-Token': 'ROTATED' },
        });
    };
    t.after(() => { globalThis.fetch = previousFetch; });

    const request = new Request(origin + '/api/official/game/time', {
        headers: { 'X-Token': 'TOKEN', 'X-Username': 'TOKEN' },
    });
    let nextCalled = false;
    const response = await onRequest({
        request,
        next: () => { nextCalled = true; return new Response('next'); },
    });
    assert.equal(nextCalled, false);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { time: 12345 });
    assert.equal(response.headers.get('x-token'), 'ROTATED');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://screeps.com/api/game/time');
    assert.equal(calls[0].init.headers.get('x-token'), 'TOKEN');
    assert.equal(calls[0].init.headers.get('accept-encoding'), 'identity');

    const crossSite = await onRequest({
        request: new Request(origin + '/api/official/game/time', {
            headers: { Origin: 'https://evil.example' },
        }),
        next: () => new Response('next'),
    });
    assert.equal(crossSite.status, 403);
    assert.equal(calls.length, 1);

    const passthrough = await onRequest({
        request: new Request(origin + '/rosmarin/'),
        next: () => new Response('next'),
    });
    assert.equal(await passthrough.text(), 'next');
});

test('Pages Functions 复用同源自定义服代理', async t => {
    const previousFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), init });
        return new Response(JSON.stringify({ time: 12345 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'X-Token': 'ROTATED' },
        });
    };
    t.after(() => { globalThis.fetch = previousFetch; });

    const target = 'https://game.example/api/game/time';
    const query = new URLSearchParams({ target });
    let nextCalled = false;
    const response = await onGameRequest({
        request: new Request(origin + '/api/game-proxy?' + query, {
            headers: { 'X-Token': 'TOKEN', 'X-Username': 'TOKEN' },
        }),
        next: () => { nextCalled = true; return new Response('next'); },
    });
    assert.equal(nextCalled, false);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { time: 12345 });
    assert.equal(response.headers.get('x-token'), 'ROTATED');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, target);
    assert.equal(calls[0].init.headers.get('x-token'), 'TOKEN');

    const passthrough = await onGameRequest({
        request: new Request(origin + '/nexus/'),
        next: () => new Response('next'),
    });
    assert.equal(await passthrough.text(), 'next');
});
