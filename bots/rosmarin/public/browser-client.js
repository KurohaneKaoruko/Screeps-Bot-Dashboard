import { appendHistory, buildExpression, consumeConsole, wrapCommand } from './protocol.js';

const limit = 8 * 1024 * 1024;

export async function decodePacket(value) {
    if (typeof value !== 'string') return value;
    if (value.length > limit * 2) throw new Error('响应过大');
    if (!value.startsWith('gz:')) return JSON.parse(value);
    const bytes = Uint8Array.from(atob(value.slice(3)), char => char.charCodeAt(0));
    const format = bytes[0] === 31 && bytes[1] === 139 ? 'gzip' : 'deflate';
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
    const decoder = new TextDecoder();
    let size = 0, text = '';
    for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > limit) { await reader.cancel(); throw new Error('解压后响应过大'); }
        text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
}

const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
const unavailable = '无法读取游戏服务器接口，请确认面板代理可用且服务器地址正确。';
const officialUnavailable = '无法读取官方服接口，请确认通过已部署的面板域名打开。';

export class BrowserClient extends EventTarget {
    constructor(commands) {
        super();
        this.commands = new Map(commands.map(command => [command.id, command]));
    }

    emit(name, data) {
        this.dispatchEvent(new CustomEvent(name, { detail: data }));
    }

    status(state) {
        this.emit('status', { state, selection: this.active?.selection, readOnly: !!this.active?.official });
    }

    disconnect() {
        const session = this.active;
        if (!session) return;
        this.active = null;
        clearTimeout(session.retry);
        clearInterval(session.poll);
        session.abort.abort();
        session.socket?.close();
        for (const item of session.pending.values()) clearTimeout(item.timer);
        this.emit('reset', {});
        this.status('disconnected');
    }

    async request(session, route, data) {
        const headers = session.token ? { 'X-Token': session.token, 'X-Username': session.token } : {};
        if (data) headers['Content-Type'] = 'application/json';
        const endpoint = session.official
            ? '/api/official/' + route
            : '/api/game-proxy?target=' + encodeURIComponent(session.selection.server + '/api/' + route);
        let response;
        try {
            response = await fetch(endpoint, {
                method: data ? 'POST' : 'GET', body: JSON.stringify(data), headers,
                mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error',
                signal: AbortSignal.any([session.abort.signal, AbortSignal.timeout(15000)]),
            });
        } catch { throw new Error(session.official ? officialUnavailable : unavailable); }
        const result = await response.json().catch(() => null);
        if (session !== this.active) throw new Error('连接已取消');
        if (!response.ok || !result || result.error) throw new Error('游戏请求失败，请检查凭据和权限（HTTP ' + response.status + '）');
        session.token = response.headers.get('X-Token') || session.token;
        return result;
    }

    async connect(profile) {
        this.disconnect();
        const { server, account, shard, official } = profile;
        const session = this.active = {
            selection: { server, account, shard }, official, token: profile.token, pending: new Map(),
            history: [], abort: new AbortController(), attempt: 0, connected: false,
        };
        this.status('connecting');
        try {
            if (!official && !session.token) {
                const login = await this.request(session, 'auth/signin', { email: profile.email, password: profile.password });
                if (!login.token) throw new Error('登录失败，未返回 Token');
                session.token = login.token;
            }
            const me = await this.request(session, 'auth/me');
            if (!me._id) throw new Error('未获取到用户 ID');
            session.user = me._id;
            if (this.active !== session) throw new Error('连接已取消');
            await this.openSocket(session);
            if (this.active !== session) throw new Error('连接已取消');
            session.poll = setInterval(() => this.poll(session), 10000);
            this.poll(session);
        } catch (error) {
            if (this.active === session) this.disconnect();
            throw error;
        }
    }

    async poll(session) {
        if (session.polling || !session.connected) return;
        session.polling = true;
        try {
            const response = await this.request(session, 'user/memory?path=dashboard&shard=' + encodeURIComponent(session.selection.shard));
            if (response.data == null || response.data === '' || response.data === 'undefined') return;
            const data = await decodePacket(response.data);
            if (data != null && session === this.active) this.snapshot(session, data);
        } catch {
            if (session === this.active) this.emit('notice', { message: '读取快照失败，请检查 Memory 权限、面板代理和 Bot 版本。' });
        } finally { session.polling = false; }
    }

    snapshot(session, data) {
        if (data?.schema !== 1 || !Number.isFinite(data.tick) || !Array.isArray(data.rooms) || !data.cpu || !data.roles || !data.gcl || !data.gpl) {
            this.emit('notice', { message: '快照格式不兼容，请更新 Bot 并检查采集设置。' });
            return;
        }
        if (data.shard && data.shard !== session.selection.shard) {
            this.emit('notice', { message: '收到其他 Shard 的数据，请检查连接设置。' });
            return;
        }
        this.emit('notice', { message: '' });
        if (session.history.at(-1)?.tick === data.tick) return;
        appendHistory(session.history, data);
        this.emit('snapshot', { snapshot: data, history: session.history });
    }

    openSocket(session) {
        return new Promise((resolve, reject) => {
            const { server, shard } = session.selection;
            const url = server.replace(/^http/, 'ws') + '/socket/' + Math.floor(Math.random() * 1000) + '/' + uid().slice(0, 8) + '/websocket';
            const socket = session.socket = new WebSocket(url);
            const current = () => this.active === session && session.socket === socket;
            const send = line => socket.send(JSON.stringify([line]));
            const channel = suffix => 'user:' + session.user + '/' + suffix;
            const memoryPath = 'memory/' + shard + '/dashboardStream';
            let ready = false, stopped = false, lastValue;
            const fail = message => {
                stopped = true;
                clearTimeout(timeout);
                socket.close();
                reject(new Error(message));
            };
            const timeout = setTimeout(() => fail('连接超时，请确认 Token 权限和 Shard。'), 15000);
            const connected = () => {
                if (ready) return;
                clearTimeout(timeout);
                session.connected = ready = true;
                session.attempt = 0;
                this.status('connected');
                resolve();
            };
            const subscribe = () => {
                send('subscribe ' + channel('console'));
                if (session.official) send('subscribe ' + channel(memoryPath));
                connected();
            };
            socket.onerror = () => {
                if (stopped) return;
                if (!ready) fail('WebSocket 连接失败，请检查网络或游戏服务器地址。');
                else socket.close();
            };
            socket.onopen = () => { if (current()) send('auth ' + session.token); };
            const handle = async message => {
                if (!current() || stopped) return;
                if (typeof message === 'string') {
                    if (message.startsWith('auth failed')) return fail('认证失败，请检查 Token 和权限。');
                    if (message.startsWith('auth ok')) {
                        session.token = message.split(' ')[2] || session.token;
                        subscribe();
                        return;
                    }
                    if (!message.startsWith('[') && !message.startsWith('gz:')) return;
                }
                const packet = await decodePacket(message);
                if (!current() || stopped || !Array.isArray(packet)) return;
                const [name, payload] = packet;
                if (session.official && name === channel(memoryPath)) {
                    connected();
                    if (lastValue === payload && payload != null) return;
                    lastValue = payload;
                    if (payload === 'too-large') this.emit('notice', { message: '快照或 Memory 过大，浏览器无法读取，请调整采集设置。' });
                    else if (!payload || payload === 'undefined' || payload === 'Incorrect memory path') {
                        this.emit('notice', { message: '当前 Shard 没有浏览器快照，请更新 Bot 并开启面板采集。' });
                    } else {
                        const snapshot = await decodePacket(payload);
                        if (current() && !stopped) this.snapshot(session, snapshot);
                    }
                } else if (name === channel('console') && payload && (!payload.shard || payload.shard === shard)) {
                    consumeConsole(payload, shard, entry => this.emit('log', { ...entry, time: Date.now() }), (id, result) => this.settle(session, id, result));
                }
            };
            let chain = Promise.resolve();
            const invalidMessage = () => {
                if (current() && !stopped) this.emit('notice', { message: '游戏消息解析失败，请检查 Bot 版本或浏览器解压支持。' });
            };
            socket.onmessage = ({ data }) => {
                if (!current() || stopped || typeof data !== 'string' || !data.startsWith('a')) return;
                chain = chain.then(async () => {
                    const messages = JSON.parse(data.slice(1));
                    if (!Array.isArray(messages)) return invalidMessage();
                    for (const message of messages) {
                        try { await handle(message); }
                        catch { invalidMessage(); }
                    }
                }).catch(invalidMessage);
            };
            socket.onclose = () => {
                clearTimeout(timeout);
                if (stopped) return;
                stopped = true;
                if (!ready) return reject(new Error('WebSocket 连接失败，请核对服务器地址和登录信息。'));
                if (!current()) return;
                session.connected = false;
                this.status('reconnecting');
                this.retry(session);
            };
        });
    }

    retry(session) {
        session.retry = setTimeout(async () => {
            if (session !== this.active) return;
            try { await this.openSocket(session); }
            catch (error) {
                if (session !== this.active) return;
                this.emit('notice', { message: error.message });
                this.retry(session);
            }
        }, Math.min(30000, 2000 * 2 ** Math.min(session.attempt++, 4)));
    }

    settle(session, id, result) {
        if (this.active !== session) return;
        const pending = session.pending.get(id);
        if (!pending) return;
        clearTimeout(pending.timer);
        session.pending.delete(id);
        this.emit('receipt', { ...pending.item, ...result, finished: Date.now() });
    }

    async command(input) {
        const session = this.active;
        if (!session?.connected || session.official) throw new Error('此连接不支持直接发送指令');
        if (JSON.stringify(input.selection) !== JSON.stringify(session.selection)) throw new Error('连接目标已变更');
        if (session.pending.size >= 12) throw new Error('等待回执的操作过多，请稍后再试');
        let expression;
        if (input.raw !== undefined) {
            if (input.confirmed !== true || typeof input.raw !== 'string' || !input.raw.trim() || input.raw.length > 16000) throw new Error('请检查并确认自定义指令');
            expression = input.raw.trim();
        } else {
            const command = this.commands.get(input.id);
            if (!command || (!command.readOnly && input.confirmed !== true)) throw new Error('请确认有效的面板指令');
            expression = buildExpression(command, input.values);
        }
        const id = uid();
        const item = { id, expression, selection: session.selection, time: Date.now(), state: 'pending' };
        const unknown = () => this.settle(session, id, { state: 'unknown', result: '未收到回执，请检查游戏。不会自动重试。' });
        session.pending.set(id, { item, timer: setTimeout(unknown, 45000) });
        this.emit('receipt', item);
        try { await this.request(session, 'user/console', { expression: wrapCommand(expression, id), shard: session.selection.shard }); }
        catch { unknown(); }
        return { id };
    }
}
