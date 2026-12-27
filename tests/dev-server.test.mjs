import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { buildAll } from '../scripts/build.mjs';
import { createDevServer } from '../scripts/dev-server.mjs';

function listen(server) {
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
    });
}

function rawRequest(base, pathname, { method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request(base + pathname, { method, headers }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({
                status: res.statusCode,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
            }));
        });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

test('本地开发服务同时提供静态面板与同源官方代理', async t => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'screeps-dashboard-'));
    buildAll({ output });
    const upstreamCalls = [];
    const upstream = async (url, init) => {
        upstreamCalls.push({ url: String(url), init });
        if (String(url).endsWith('/api/auth/signin')) {
            return new Response(JSON.stringify({ token: 'SIGNIN_TOKEN' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        return new Response(JSON.stringify({ time: 777 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'X-Token': 'NEXT_TOKEN', 'Content-Encoding': 'gzip' },
        });
    };
    const server = createDevServer({ root: output, upstreamFetch: upstream });
    const base = await listen(server);
    t.after(async () => {
        server.closeAllConnections?.();
        await new Promise(resolve => server.close(resolve));
        fs.rmSync(output, { recursive: true, force: true });
    });

    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /^text\/html/);
    assert.match(await home.text(), /Screeps Bot Dashboard/);

    const rosmarin = await fetch(base + '/rosmarin/');
    assert.equal(rosmarin.status, 200);
    assert.match(await rosmarin.text(), /data-runtime="static"/);
    const bootstrap = await (await fetch(base + '/rosmarin/bootstrap.json')).json();
    assert.ok(bootstrap.commands.length >= 181);

    const nexus = await fetch(base + '/nexus/');
    assert.equal(nexus.status, 200);
    const nexusJs = await fetch(base + '/nexus/world-data.js');
    assert.equal(nexusJs.status, 200);
    assert.match(nexusJs.headers.get('content-type'), /javascript/);
    assert.equal((await fetch(base + '/nexus/world.mjs')).status, 404);
    assert.equal((await fetch(base + '/missing')).status, 404);
    assert.equal((await fetch(base + '/..%2f..%2fpackage.json')).status, 404);

    const proxy = await fetch(base + '/api/official/game/time', {
        headers: { 'X-Token': 'TOKEN', 'X-Username': 'TOKEN' },
    });
    assert.equal(proxy.status, 200);
    assert.deepEqual(await proxy.json(), { time: 777 });
    assert.equal(proxy.headers.get('x-token'), 'NEXT_TOKEN');
    assert.equal(proxy.headers.get('content-encoding'), null);
    const timeCall = upstreamCalls.at(-1);
    assert.equal(timeCall.url, 'https://screeps.com/api/game/time');
    assert.equal(timeCall.init.method, 'GET');
    assert.equal(timeCall.init.headers.get('x-token'), 'TOKEN');
    assert.equal(timeCall.init.headers.get('accept-encoding'), 'identity');
    assert.equal(timeCall.init.headers.get('cookie'), null);

    const signin = await fetch(base + '/api/official/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.c', password: 'pw' }),
    });
    assert.equal(signin.status, 200);
    assert.deepEqual(await signin.json(), { token: 'SIGNIN_TOKEN' });
    const signinCall = upstreamCalls.at(-1);
    assert.equal(signinCall.url, 'https://screeps.com/api/auth/signin');
    assert.equal(signinCall.init.method, 'POST');
    assert.deepEqual(JSON.parse(new TextDecoder().decode(signinCall.init.body)), { email: 'a@b.c', password: 'pw' });

    const target = 'https://game.example/api/game/time';
    const customProxy = await fetch(base + '/api/game-proxy?' + new URLSearchParams({ target }), {
        headers: { 'X-Token': 'CUSTOM' },
    });
    assert.equal(customProxy.status, 200);
    assert.deepEqual(await customProxy.json(), { time: 777 });
    assert.equal(customProxy.headers.get('x-token'), 'NEXT_TOKEN');
    const customCall = upstreamCalls.at(-1);
    assert.equal(customCall.url, target);
    assert.equal(customCall.init.headers.get('x-token'), 'CUSTOM');

    const localTarget = 'http://127.0.0.1:21025/api/auth/me';
    const localProxy = await fetch(base + '/api/game-proxy?' + new URLSearchParams({ target: localTarget }));
    assert.equal(localProxy.status, 200);
    assert.equal(upstreamCalls.at(-1).url, localTarget);

    const crossSite = await rawRequest(base, '/api/official/game/time', {
        headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(crossSite.status, 403);
    const crossSitePost = await rawRequest(base, '/api/official/auth/signin', {
        method: 'POST',
        headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
        body: '{"email":"a@b.c","password":"pw"}',
    });
    assert.equal(crossSitePost.status, 403);
});
