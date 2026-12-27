// 同源代理：只转发官方服实际使用的只读/登录端点，不保存 Token。
export const OFFICIAL_ORIGIN = 'https://screeps.com';
export const OFFICIAL_PREFIX = '/api/official/';

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 20000;

const routes = new Map([
    ['auth/me', 'GET'],
    ['auth/signin', 'POST'],
    ['user/memory', 'GET'],
    ['user/console', 'POST'],
    ['game/time', 'GET'],
    ['game/room-objects', 'GET'],
    ['game/room-terrain', 'GET'],
    ['game/market/orders-index', 'GET'],
    ['game/market/my-orders', 'GET'],
    ['game/market/orders', 'GET'],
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

/**
 * 处理 `/api/official/*` 请求。不是该前缀时返回 null，交给静态资源处理。
 * @param {Request} request
 * @param {{ upstreamFetch?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<Response | null>}
 */
export async function handleOfficialProxy(request, options = {}) {
    let url;
    try { url = new URL(request.url); } catch { return null; }
    if (url.pathname !== '/api/official' && !url.pathname.startsWith(OFFICIAL_PREFIX)) return null;

    if (!sameOriginRequest(request, url)) return json({ error: '已拒绝跨站来源请求' }, 403);

    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
        return json({ error: '仅支持 GET 和 POST' }, 405, { Allow: 'GET, POST' });
    }

    const rest = url.pathname.slice(OFFICIAL_PREFIX.length);
    if (!routes.has(rest)) return json({ error: '不支持的官方服接口' }, 403);
    const expectedMethod = routes.get(rest);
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
        upstream = await upstreamFetch(`${OFFICIAL_ORIGIN}/api/${rest}${url.search}`, {
            method,
            headers,
            body,
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch {
        return json({ error: '官方服务器请求失败或超时' }, 502);
    }
    if (upstream.status >= 300 && upstream.status < 400) {
        return json({ error: '官方服务器返回了意外跳转' }, 502);
    }

    const responseHeaders = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    const rotated = upstream.headers.get('x-token');
    if (rotated) responseHeaders.set('X-Token', rotated);
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
