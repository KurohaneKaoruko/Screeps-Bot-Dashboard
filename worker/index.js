import { handleOfficialProxy } from '../shared/official-proxy.js';
import { handleGameProxy } from '../shared/game-proxy.js';

export default {
    async fetch(request, env) {
        const proxied = await handleOfficialProxy(request) ?? await handleGameProxy(request);
        if (proxied) return proxied;
        if (env?.ASSETS) return env.ASSETS.fetch(request);
        return new Response('Not found', { status: 404 });
    },
};
