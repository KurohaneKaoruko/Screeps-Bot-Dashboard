// 只发布静态面板所需的公开文件，不包含旧网关与测试代码。
export const publicFiles = Object.freeze([
    'index.html', 'styles.css', 'world.css', 'favicon.ico', 'favicon.svg', 'config.json',
    'app.js', 'ui.js', 'control.js', 'detail.js', 'views.js', 'paint.js', 'world.js', 'camera.js',
    'commands.js', 'catalog.js', 'gameStream.js', 'snapshot.js', 'browserClient.js', 'browserCodec.js',
    'profiles.js', 'connections.js', 'room.mjs', 'world.mjs', 'market.mjs',
]);
