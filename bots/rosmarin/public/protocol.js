const prefix = '__ROSMARIN_PANEL__';

export function wrapCommand(expression, id) {
    return `(()=>{try{const r=(${expression});console.log(${JSON.stringify(prefix)}+JSON.stringify({id:${JSON.stringify(id)},ok:!(r instanceof Error)&&!(typeof r==='number'&&r<0),result:r instanceof Error?r.message:r}));}catch(e){console.log(${JSON.stringify(prefix)}+JSON.stringify({id:${JSON.stringify(id)},ok:false,result:String(e)}));}})()`;
}

export function decodeEntities(text) {
    return String(text).replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, entity => {
        const names = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' };
        const lower = entity.toLowerCase();
        if (names[lower]) return names[lower];
        const code = lower.startsWith('&#x') ? parseInt(lower.slice(3, -1), 16) : Number(lower.slice(2, -1));
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    });
}

export function consumeConsole(payload, shard, addLog, settle) {
    for (const [kind, lines] of Object.entries(payload.messages || {})) {
        for (const line of Array.isArray(lines) ? lines : []) {
            const decoded = decodeEntities(line);
            const offset = decoded.indexOf(prefix);
            if (offset >= 0) {
                try {
                    const result = JSON.parse(decoded.slice(offset + prefix.length));
                    settle(result.id, { state: result.ok ? 'success' : 'error', result: result.result ?? '执行结束（无返回值，请结合日志确认）' });
                    continue;
                } catch { /* 非面板回执，按普通日志显示 */ }
            }
            if (line !== 'undefined') addLog({ kind: kind === 'results' ? 'result' : 'log', text: decoded, shard });
        }
    }
    if (payload.error) addLog({ kind: 'error', text: decodeEntities(payload.error), shard });
}

export function appendHistory(history, data) {
    history.push({ tick: data.tick, time: data.timestamp, cpu: data.cpu.used, bucket: data.cpu.bucket, credits: data.credits, energy: data.rooms.reduce((sum, room) => sum + room.energy, 0), creeps: Object.values(data.roles).reduce((sum, count) => sum + count, 0) });
    if (history.length > 360) history.shift();
}

/** null 表示省略可选参数；仅序列化 JSON 数据，禁止通过表单注入表达式。 */
export function buildExpression(command, values) {
    if (!Array.isArray(values)) throw new Error('参数须为数组');
    const args = [];
    for (let i = 0; i < command.fields.length; i++) {
        const field = command.fields[i];
        const value = values[i];
        if (value === null || value === undefined || value === '') {
            if (!field.optional) throw new Error(`请填写 ${field.label}`);
            if (field.type !== 'list') args.push('undefined');
            continue;
        }
        if (field.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new Error(`${field.label} 须为数字`);
        if (field.type === 'boolean' && typeof value !== 'boolean') throw new Error(`${field.label} 须为布尔值`);
        if (field.type === 'json' && (typeof value !== 'object' || value === null)) throw new Error(`${field.label} 须为 JSON 对象或数组`);
        if (field.children) {
            if (Array.isArray(value)) throw new Error(`${field.label} 须为对象`);
            for (const child of field.children) {
                if (value[child.name] == null || value[child.name] === '') { if (!child.optional) throw new Error(`请填写 ${child.label}`); continue; }
                if (typeof value[child.name] !== child.type || child.type === 'number' && !Number.isFinite(value[child.name])) throw new Error(`${child.label} 类型错误`);
            }
        }
        if (field.type === 'string' && typeof value !== 'string') throw new Error(`${field.label} 须为文本`);
        if (field.type === 'scalar' && !(typeof value === 'string' || typeof value === 'number' && Number.isFinite(value))) throw new Error(`${field.label} 须为文本或数字`);
        if (field.choices && !field.choices.includes(value)) throw new Error(`${field.label} 不是有效选项`);
        if (field.type === 'list') {
            if (!Array.isArray(value) || value.some(v => typeof v !== 'string' || !v.trim())) throw new Error('列表参数须为非空文本组成的数组');
            if (!field.optional && !value.length) throw new Error(`请填写 ${field.label}`);
            args.push(...value.map(v => JSON.stringify(v)));
        } else args.push(JSON.stringify(value));
    }
    while (args.at(-1) === 'undefined') args.pop();
    return command.getter ? command.id : `${command.id}(${args.join(', ')})`;
}
