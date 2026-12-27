import { handleOfficialProxy } from '../../../shared/official-proxy.js';

// Cloudflare Pages Git 集成使用 Pages Functions；与 Worker 共用同一套代理规则。
export async function onRequest(context) {
    const response = await handleOfficialProxy(context.request);
    return response ?? context.next();
}
