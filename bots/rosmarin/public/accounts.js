export const officialServer = 'https://screeps.com';

export function normalizeAccount(input, page = location) {
    const text = key => typeof input?.[key] === 'string' ? input[key].trim() : '';
    const account = text('account'), shard = text('shard'), token = text('token');
    if (!account || account.length > 64) throw new Error('请填写账号名称，最多 64 个字符');
    if (!/^[\w-]{1,40}$/.test(shard)) throw new Error('请填写有效的 Shard');
    let url;
    try { url = new URL(text('server')); } catch { throw new Error('请输入完整的游戏服务器地址'); }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
        throw new Error('请使用 HTTPS 游戏服务器，本机回环地址可用 HTTP');
    }
    if (url.username || url.password || url.search || url.hash || url.origin === page.origin) {
        throw new Error('请填写独立的游戏服务器地址，不能包含登录信息、查询参数或片段');
    }
    const server = url.origin + url.pathname.replace(/\/+$/, '');
    const official = url.origin === officialServer;
    const password = typeof input?.password === 'string' ? input.password : '';
    const email = text('email');
    if (token && (/\s/.test(token) || token.length > 4096)) throw new Error('请检查 Token 格式');
    if (official && !token) throw new Error('请填写 Screeps Token');
    if (!token && (!email || !password || password.length > 4096)) throw new Error('请填写邮箱和密码');
    return { account, server, shard, official, ...(token ? { token } : { email, password }) };
}

export function accountStore(page = location) {
    const key = 'rosmarin.accounts.v1:' + new URL('.', page.href).pathname;
    const list = () => {
        try {
            const values = JSON.parse(localStorage.getItem(key) || '[]');
            if (!Array.isArray(values)) return [];
            return values.flatMap(value => {
                try { return [normalizeAccount(value, page)]; } catch { return []; }
            });
        } catch { return []; }
    };
    const same = (a, b) => a.account === b?.account && a.server === b?.server && a.shard === b?.shard;
    function replace(previous, next) {
        const items = list().filter(a => !same(a, previous) && !same(a, next));
        if (next) items.unshift(normalizeAccount(next, page));
        try {
            if (items.length) localStorage.setItem(key, JSON.stringify(items));
            else localStorage.removeItem(key);
        } catch { throw new Error('浏览器禁止写入本地存储，请检查隐私设置'); }
    }
    return { key, list, same, replace };
}
