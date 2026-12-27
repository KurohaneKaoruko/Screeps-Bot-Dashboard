import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll } from '../scripts/build.mjs';
import { bots } from '../shell/bots.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('构建输出只包含外壳、两套面板与公开数据', t => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'screeps-dashboard-'));
    t.after(() => fs.rmSync(output, { recursive: true, force: true }));
    fs.writeFileSync(path.join(output, 'stale.txt'), 'stale');

    buildAll({ output });
    assert.equal(fs.existsSync(path.join(output, 'stale.txt')), false);
    assert.deepEqual(fs.readdirSync(output).sort(), ['app.js', 'bots.js', 'favicon.svg', 'index.html', 'nexus', 'rosmarin', 'style.css']);

    assert.deepEqual(bots.map(bot => bot.id), ['rosmarin', 'nexus']);
    for (const bot of bots) {
        assert.match(bot.path, /^\/[a-z0-9-]+\/$/);
        assert.ok(fs.existsSync(path.join(output, bot.id, 'index.html')));
    }

    // Rosmarin
    const rosmarin = path.join(output, 'rosmarin');
    const rosmarinHtml = fs.readFileSync(path.join(rosmarin, 'index.html'), 'utf8');
    assert.match(rosmarinHtml, /data-runtime="static"/);
    assert.doesNotMatch(rosmarinHtml, /(?:href|src)="\//);
    const bootstrap = JSON.parse(fs.readFileSync(path.join(rosmarin, 'bootstrap.json'), 'utf8'));
    assert.ok(bootstrap.commands.length >= 181);
    assert.ok(bootstrap.groups && bootstrap.suggestions?.roles?.length && bootstrap.suggestions?.teams?.length);
    assert.equal(Object.hasOwn(bootstrap, 'credentialMode'), false);
    assert.equal(Object.hasOwn(bootstrap, 'nonce'), false);
    assert.equal(Object.hasOwn(bootstrap, 'targets'), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(rosmarin, 'demo.json'), 'utf8')).demo, true);
    const rosmarinDialog = fs.readFileSync(path.join(rosmarin, 'account-dialog.js'), 'utf8');
    assert.doesNotMatch(rosmarinDialog, /official-room|connect-identity|自己的房间名或用户 ID/);
    assert.match(rosmarinDialog, /通过本站代理访问 screeps\.com/);
    const rosmarinApp = fs.readFileSync(path.join(rosmarin, 'app.js'), 'utf8');
    for (const stale of ['staticSite', 'showLogin', 'authRequired', '/api/login', '/api/events', 'EventSource', '.secret.json', '凭据仅存服务端', 'reload-targets']) {
        assert.equal(rosmarinApp.includes(stale), false, stale);
    }
    const rosmarinClient = fs.readFileSync(path.join(rosmarin, 'browser-client.js'), 'utf8');
    assert.match(rosmarinClient, /\/api\/official\//);
    assert.match(rosmarinClient, /auth\/me/);
    assert.doesNotMatch(rosmarinClient, /session\.room\b|roomChannel|identity/);
    const rosmarinAccounts = fs.readFileSync(path.join(rosmarin, 'accounts.js'), 'utf8');
    assert.doesNotMatch(rosmarinAccounts, /identity/);

    // Nexus
    const nexus = path.join(output, 'nexus');
    const nexusFiles = fs.readdirSync(nexus);
    assert.equal(nexusFiles.some(name => name.endsWith('.mjs')), false);
    for (const file of ['world-data.js', 'room-data.js', 'market-data.js']) assert.ok(nexusFiles.includes(file), file);
    for (const file of nexusFiles.filter(name => name.endsWith('.js'))) {
        const source = fs.readFileSync(path.join(nexus, file), 'utf8');
        assert.doesNotMatch(source, /\.mjs(?:["']|$)/m, file);
    }
    for (const legacy of ['auth.mjs', 'login.html', 'login.js', 'server.mjs', 'live.mjs', 'stream.mjs']) {
        assert.equal(fs.existsSync(path.join(nexus, legacy)), false, legacy);
        assert.equal(fs.existsSync(path.join(root, 'bots', 'nexus', legacy)), false, legacy);
    }
    const nexusHtml = fs.readFileSync(path.join(nexus, 'index.html'), 'utf8');
    assert.match(nexusHtml, /data-access="browser"/);
    assert.doesNotMatch(nexusHtml, /id="logout"/);
    const nexusClient = fs.readFileSync(path.join(nexus, 'browserClient.js'), 'utf8');
    assert.match(nexusClient, /\/api\/official\//);
    assert.doesNotMatch(nexusClient, /\.secret\.json/);
    const nexusControl = fs.readFileSync(path.join(nexus, 'control.js'), 'utf8');
    assert.doesNotMatch(nexusControl, /\/api\/connections|切换共享连接|\/api\/logout/);
    const nexusUi = fs.readFileSync(path.join(nexus, 'ui.js'), 'utf8');
    assert.doesNotMatch(nexusUi, /请重新登录面板|response\.status === 401|fetch\(path/);

    // 任何发布内容都不应再出现旧本地服务或配置文件入口
    for (const dir of [output, rosmarin, nexus]) {
        for (const name of fs.readdirSync(dir)) {
            if (!/\.(?:js|html|mjs|json)$/.test(name)) continue;
            const text = fs.readFileSync(path.join(dir, name), 'utf8');
            assert.equal(text.includes('.secret.json'), false, path.join(dir, name));
            assert.equal(text.includes('/api/login'), false, path.join(dir, name));
        }
    }
});

test('构建可重复执行且不保留旧资源', t => {
    const output = fs.mkdtempSync(path.join(os.tmpdir(), 'screeps-dashboard-'));
    t.after(() => fs.rmSync(output, { recursive: true, force: true }));
    buildAll({ output });
    fs.writeFileSync(path.join(output, 'rosmarin', 'extra.js'), 'old');
    buildAll({ output });
    assert.equal(fs.existsSync(path.join(output, 'rosmarin', 'extra.js')), false);
});
