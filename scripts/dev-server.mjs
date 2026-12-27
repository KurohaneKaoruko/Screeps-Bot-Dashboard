import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll } from './build.mjs';
import { handleOfficialProxy } from '../shared/official-proxy.js';
import { handleGameProxy } from '../shared/game-proxy.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = path.join(projectRoot, 'dist');
const MAX_INCOMING_BYTES = 1024 * 1024;

const mimeTypes = new Map([
    ['.html', 'text/html; charset=utf-8'],
    ['.js', 'text/javascript; charset=utf-8'],
    ['.mjs', 'text/javascript; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.json', 'application/json; charset=utf-8'],
    ['.svg', 'image/svg+xml'],
    ['.ico', 'image/x-icon'],
    ['.png', 'image/png'],
    ['.txt', 'text/plain; charset=utf-8'],
]);

function sendText(res, status, text, headers = {}) {
    res.writeHead(status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        ...headers,
    });
    res.end(text);
}

async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_INCOMING_BYTES) {
            const error = new Error('Request body too large');
            error.status = 413;
            throw error;
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function handleStatic(req, res, url, root) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendText(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    }
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); }
    catch { return sendText(res, 400, 'Bad request'); }
    if (pathname.includes('\0')) return sendText(res, 400, 'Bad request');

    let relative = pathname.replace(/^\/+/, '');
    if (relative === '') relative = 'index.html';
    const target = path.resolve(root, relative);
    const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
    if (target !== root && !target.startsWith(rootWithSep)) return sendText(res, 404, 'Not found');

    let stats;
    try { stats = await fs.promises.stat(target); }
    catch { return sendText(res, 404, 'Not found'); }
    if (stats.isDirectory()) {
        if (!url.pathname.endsWith('/')) {
            res.writeHead(302, { Location: url.pathname + '/' + url.search, 'Cache-Control': 'no-store' });
            return res.end();
        }
        return serveFile(req, res, path.join(target, 'index.html'));
    }
    return serveFile(req, res, target);
}

async function serveFile(req, res, file) {
    let stats;
    try { stats = await fs.promises.stat(file); }
    catch { return sendText(res, 404, 'Not found'); }
    if (!stats.isFile()) return sendText(res, 404, 'Not found');
    const type = mimeTypes.get(path.extname(file).toLowerCase()) ?? 'application/octet-stream';
    res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stats.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
}

async function toFetchRequest(req, url) {
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
        if (value == null) continue;
        if (['host', 'connection', 'transfer-encoding', 'content-length'].includes(name)) continue;
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const method = req.method || 'GET';
    const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
    return new Request(url.href, { method, headers, body });
}

export function createDevServer({ root = distRoot, upstreamFetch = fetch } = {}) {
    const resolvedRoot = path.resolve(root);
    return http.createServer(async (req, res) => {
        try {
            const host = req.headers.host || '127.0.0.1';
            const url = new URL(req.url || '/', `http://${host}`);
            if (url.pathname === '/api/official' || url.pathname.startsWith('/api/official/') || url.pathname === '/api/game-proxy') {
                const request = await toFetchRequest(req, url);
                const response = await handleOfficialProxy(request, { upstreamFetch })
                    ?? await handleGameProxy(request, { upstreamFetch, allowPrivateHosts: true });
                const headers = {};
                for (const [name, value] of response.headers) headers[name] = value;
                res.writeHead(response.status, headers);
                res.end(Buffer.from(await response.arrayBuffer()));
                return;
            }
            await handleStatic(req, res, url, resolvedRoot);
        } catch (error) {
            if (error?.status === 413) return sendText(res, 413, 'Request body too large');
            if (!res.headersSent) return sendText(res, 500, 'Internal server error');
            res.end();
        }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    buildAll();
    const port = Number(process.env.PORT || 8787);
    const host = process.env.HOST || '127.0.0.1';
    const server = createDevServer();
    server.listen(port, host, () => {
        console.log(`本地面板已启动: http://${host}:${port}/`);
        console.log(`官方服代理: http://${host}:${port}/api/official/* -> https://screeps.com/api/*`);
        console.log(`自定义服代理: http://${host}:${port}/api/game-proxy?target=*`);
    });
}
