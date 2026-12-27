import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicAssets, dataAssets } from './assets.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));

export function buildRosmarin(output = path.join(directory, 'dist')) {
    const files = new Map();
    for (const asset of publicAssets) {
        const source = path.join(directory, 'public', asset);
        if (!fs.lstatSync(source).isFile()) throw new Error('静态资源必须是普通文件');
        files.set(asset, fs.readFileSync(source, 'utf8'));
    }
    const html = files.get('index.html');
    if (!html.includes('data-runtime="static"')) throw new Error('面板运行模式标记应为 static');
    if (/(?:href|src)="\//.test(html)) throw new Error('面板资源必须使用相对路径');
    for (const data of dataAssets) {
        const source = path.join(directory, 'data', data);
        if (!fs.lstatSync(source).isFile()) throw new Error('数据文件必须是普通文件');
        const raw = fs.readFileSync(source, 'utf8');
        JSON.parse(raw);
        files.set(data, raw);
    }
    if (fs.existsSync(output) && !fs.lstatSync(output).isDirectory()) throw new Error('输出目录无效');
    fs.rmSync(output, { recursive: true, force: true });
    fs.mkdirSync(output, { recursive: true });
    for (const [name, data] of files) fs.writeFileSync(path.join(output, name), data);
    return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log('Rosmarin 面板已生成', buildRosmarin());
}
