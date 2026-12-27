// 同源游戏服代理：仅转发自定义服务器的 Screeps API 白名单端点，不保存凭据。
export const GAME_PROXY_PATH = '/api/game-proxy';

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 20000;

const routes = new Map([
    ['/api/auth/me', 'GET'],
    ['/api/auth/signin', 'POST'],
    ['/api/user/memory', 'GET'],
    ['/api/user/console', 'POST'],
    ['/api/game/time', 'GET'],
    ['/api/game/room-objects', 'GET'],
    ['/api/game/room-terrain', 'GET'],
    ['/api/game/market/orders-index', 'GET'],
    ['/api/game/market/my-orders', 'GET'],
    ['/api/game/market/orders', 'GET'],
]);

function json(data, status = 200, extra = {}) {
    const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...extra,
    });
    return new Response(JSON.stringify(data), { status, headers });
}

function sameOriginRequest(request, url) {
    const origin = request.headers.get('origin');
    if (origin) {
        if (origin === 'null') return false;
        try {
            if (new URL(origin).origin !== url.origin) return false;
        } catch { return false; }
    }
    const referer = request.headers.get('referer');
    if (referer) {
        try {
            if (new URL(referer).origin !== url.origin) return false;
        } catch { return false; }
    }
    const site = request.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return false;
    return true;
}

function blockedHost(hostname) {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
    if (host === '0.0.0.0' || host === '::' || host === '::1' || host.startsWith('::ffff:')) return true;
    if (/^(?:127|10|192\.168|169\.254)\./.test(host)) return true;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return true;
    if (/^(?:f[cd][0-9a-f]{2}|fe80):/i.test(host)) return true;
    return false;
}

function resolveTarget(raw, pageUrl, allowPrivateHosts) {
    if (typeof raw !== 'string' || !raw || raw.length > 4096) return { error: '缺少有效的游戏服务器地址', status: 400 };
    let target;
    try { target = new URL(raw); } catch { return { error: '缺少有效的游戏服务器地址', status: 400 }; }
    if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password || target.hash) {
        return { error: '游戏服务器地址无效', status: 400 };
    }
    if (target.origin === pageUrl.origin) return { error: '游戏服务器地址不能指向面板本身', status: 400 };
    if (!allowPrivateHosts && blockedHost(target.hostname)) return { error: '不支持代理该游戏服务器地址', status: 400 };
    const route = [...routes.keys()].find(path => target.pathname.endsWith(path));
    if (!route) return { error: '不支持的代理接口', status: 403 };
    return { target, route };
}

/**
 * 处理 `/api/game-proxy?target=...` 请求。不是该路径时返回 null，交给其他处理器。
 * @param {Request} request
 * @param {{ upstreamFetch?: typeof fetch, timeoutMs?: number, allowPrivateHosts?: boolean }} [options]
 * @returns {Promise<Response | null>}
 */
export async function handleGameProxy(request, options = {}) {
    let url;
    try { url = new URL(request.url); } catch { return null; }
    if (url.pathname !== GAME_PROXY_PATH) return null;

    if (!sameOriginRequest(request, url)) return json({ error: '已拒绝跨站来源请求' }, 403);

    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
        return json({ error: '仅支持 GET 和 POST' }, 405, { Allow: 'GET, POST' });
    }

    const resolved = resolveTarget(url.searchParams.get('target'), url, options.allowPrivateHosts === true);
    if (resolved.error) return json({ error: resolved.error }, resolved.status);
    const { target, route } = resolved;
    const expectedMethod = routes.get(route);
    if (method !== expectedMethod) {
        return json({ error: '请求方法与该接口不匹配' }, 405, { Allow: expectedMethod });
    }

    const headers = new Headers({
        Accept: 'application/json',
        'Accept-Encoding': 'identity',
    });
    const token = request.headers.get('x-token');
    const username = request.headers.get('x-username');
    if (token) headers.set('X-Token', token);
    if (username) headers.set('X-Username', username);

    let body;
    if (method === 'POST') {
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
            return json({ error: '请求内容过大' }, 413);
        }
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.byteLength > MAX_BODY_BYTES) return json({ error: '请求内容过大' }, 413);
        try { JSON.parse(new TextDecoder().decode(bytes)); }
        catch { return json({ error: '请求内容不是有效的 JSON' }, 400); }
        body = bytes;
        headers.set('Content-Type', 'application/json');
    }

    const upstreamFetch = options.upstreamFetch ?? fetch;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let upstream;
    try {
        upstream = await upstreamFetch(target.href, {
            method,
            headers,
            body,
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch {
        return json({ error: '游戏服务器请求失败或超时' }, 502);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
        return json({ error: '游戏服务器返回了意外跳转' }, 502);
    }

    const responseHeaders = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    const rotated = upstream.headers.get('x-token');
    if (rotated) responseHeaders.set('X-Token', rotated);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
