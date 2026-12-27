import { accountStore, normalizeAccount, officialServer } from './accounts.js';

export function openAccountDialog({ client, selection, showDialog, escape, icon, toast, onDemo }) {
    const store = accountStore();
    const accounts = store.list();
    const active = accounts.findIndex(item => store.same(item, selection));
    const options = accounts.map((item, index) =>
        `<option value="${index}">${escape(item.account)} · ${escape(item.shard)} · ${escape(new URL(item.server).host)}</option>`).join('');
    const body = `
        <form id="account-form" autocomplete="off">
            <div class="form-field" ${accounts.length ? '' : 'hidden'}>
                <label for="connect-target">此浏览器中的账号</label>
                <div class="account-selector"><select id="connect-target" class="field-control">${options}<option value="new">＋ 添加账号</option></select>
                    <button class="icon-btn" type="button" id="forget-account" aria-label="删除已保存的账号" title="删除已保存的账号">${icon('trash')}</button></div>
            </div>
            <div id="account-details">
                <div class="account-pair">
                    <div class="form-field"><label for="connect-server">游戏服务器</label><select class="field-control" id="connect-server"><option value="official">Screeps 官服</option><option value="custom">自定义服务器</option></select></div>
                    <div class="form-field"><label for="connect-shard">Shard</label><input class="field-control" id="connect-shard" value="shard3" maxlength="40" required></div>
                </div>
                <div class="form-field" id="custom-url" hidden><label for="connect-url">服务器地址</label><input class="field-control" id="connect-url" placeholder="https://game.example.org" type="url" spellcheck="false"></div>
                <div class="form-field"><label for="connect-account">账号名称 <small>用于区分已保存的连接</small></label><input class="field-control" id="connect-account" maxlength="64" placeholder="我的账号" required></div>
                <div class="form-field" id="login-method" hidden><label for="connect-method">登录方式</label><select id="connect-method" class="field-control"><option value="token">Token</option><option value="password">邮箱和密码</option></select></div>
                <div class="form-field" id="login-token"><label for="connect-token">Token <a href="https://screeps.com/a/#!/account/auth-tokens" target="_blank" rel="noopener noreferrer" id="token-link">管理官网 Token ${icon('external')}</a></label><input type="password" class="field-control mono" id="connect-token" maxlength="4096" placeholder="粘贴游戏令牌" autocomplete="off" spellcheck="false"></div>
                <div id="login-password" hidden>
                    <div class="form-field"><label for="connect-email">邮箱</label><input id="connect-email" type="email" class="field-control" autocomplete="off"></div>
                    <div class="form-field"><label for="connect-password">密码</label><input id="connect-password" type="password" class="field-control" autocomplete="off" maxlength="4096"></div>
                </div>
                <label class="remember-account"><input id="remember-account" type="checkbox" checked> 在此浏览器记住登录信息</label>
            </div>
            <div id="saved-details" hidden></div>
            <div class="account-privacy">${icon('shield')}<div><strong id="account-host"></strong><p id="account-hint"></p><p>仅在本机浏览器明文保存，本站同源页面可读取。公用设备请取消勾选。</p></div></div>
            <div class="error-message" role="alert" id="connection-error"></div>
        </form>`;
    const footer = `<button class="btn ghost" data-action="close-dialog">${selection ? '取消' : '继续演示'}</button><button type="submit" form="account-form" class="btn primary" id="connect-submit">${icon('connect')}连接 Bot</button>`;
    const dialog = showDialog('连接你的 Bot', body, footer, 'account-dialog');
    const el = id => dialog.querySelector('#' + id);
    const form = el('account-form');
    const value = name => el('connect-' + name).value.trim();
    const select = el('connect-target');
    const saved = () => accounts[Number(select.value)];
    const error = el('connection-error');
    const submit = el('connect-submit');
    let connecting = false;
    const resetSecrets = () => { el('connect-token').value = ''; el('connect-password').value = ''; };
    function update() {
        const item = saved();
        const official = item ? item.official : value('server') === 'official';
        const password = !official && value('method') === 'password';
        el('account-details').hidden = !!item;
        el('saved-details').hidden = !item;
        el('saved-details').textContent = item ? [item.server, item.shard].filter(Boolean).join('  /  ') : '';
        el('forget-account').hidden = !item;
        el('custom-url').hidden = el('login-method').hidden = official;
        el('token-link').hidden = !official;
        el('login-password').hidden = !password;
        el('login-token').hidden = password;
        for (const field of el('account-details').querySelectorAll('input,select')) {
            field.disabled = !!field.closest('[hidden]');
            field.required = !field.disabled && field.type !== 'checkbox';
        }
        el('account-host').textContent = official ? '通过本站代理访问 screeps.com · 只读' : 'API 通过本站代理访问，WebSocket 直连所填服务器';
        el('account-hint').textContent = official ? '使用支持 WebSocket 和 Memory 的 Token，将自动读取账号信息并建立只读连接。指令请复制到游戏控制台执行。' : '仅向指定的游戏服务器发送凭据，WebSocket 需可从当前浏览器访问。仅连接你信任的服务器。';
        error.textContent = '';
    }
    select.value = accounts.length ? String(Math.max(active, 0)) : 'new';
    select.onchange = () => { resetSecrets(); update(); };
    el('connect-server').onchange = () => {
        resetSecrets();
        el('connect-shard').value = value('server') === 'official' ? 'shard3' : 'shard0';
        update();
    };
    el('connect-method').onchange = () => { resetSecrets(); update(); };
    el('forget-account').onclick = () => {
        const item = saved();
        if (!item || !confirm('删除此浏览器中保存的“' + item.account + '”登录信息？')) return;
        try {
            store.replace(item, null);
            if (store.same(item, selection)) { client.disconnect(); onDemo(); }
            accounts.splice(Number(select.value), 1);
            select.options[select.selectedIndex].remove();
            Array.from(select.options).slice(0, -1).forEach((option, i) => { option.value = String(i); });
            select.value = accounts.length ? '0' : 'new';
            select.closest('.form-field').hidden = !accounts.length;
            update();
            toast('已删除浏览器中的登录信息');
        } catch (reason) { error.textContent = reason.message; }
    };
    update();
    if (!accounts.length) el('connect-account').focus();
    dialog.addEventListener('close', () => {
        if (connecting) client.disconnect();
        form.reset();
        accounts.length = 0;
        if (!dialog.open) dialog.replaceChildren();
    }, { once: true });
    form.onsubmit = async event => {
        event.preventDefault();
        if (connecting) return;
        const item = saved();
        const official = value('server') === 'official';
        const remember = !item && el('remember-account').checked;
        try {
            const profile = item || normalizeAccount({
                account: value('account'), server: official ? officialServer : value('url'), shard: value('shard'),
                token: value('token'), email: value('email'), password: el('connect-password').value,
            });
            if (remember && accounts.some(a => store.same(a, profile)) && !confirm('连接成功后替换同名账号的登录信息？')) return;
            connecting = true;
            error.textContent = '';
            for (const control of form.elements) control.disabled = true;
            submit.disabled = true;
            submit.textContent = '正在连接…';
            await client.connect(profile);
            if (!dialog.open || !form.isConnected) return;
            connecting = false;
            if (remember) {
                try { store.replace(null, profile); } catch (reason) { toast(reason.message, 'error'); }
            }
            dialog.close();
            toast('已连接游戏服务器');
        } catch (reason) {
            connecting = false;
            if (!dialog.open || !form.isConnected) return;
            for (const control of form.elements) control.disabled = false;
            update();
            error.textContent = reason.message;
            submit.disabled = false;
            submit.textContent = '重新连接';
        }
    };
}
