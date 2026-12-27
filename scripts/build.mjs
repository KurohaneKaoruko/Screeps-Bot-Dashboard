import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRosmarin } from '../bots/rosmarin/build.mjs';
import { buildNexus } from '../bots/nexus/build.mjs';
import { shellAssets } from '../shell/assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function buildAll({ output = path.join(root, 'dist') } = {}) {
    if (fs.existsSync(output) && !fs.lstatSync(output).isDirectory()) throw new Error('输出目录无效');
    fs.rmSync(output, { recursive: true, force: true });
    fs.mkdirSync(output, { recursive: true });
    for (const asset of shellAssets) {
        const source = path.join(root, 'shell', asset);
        if (!fs.lstatSync(source).isFile()) throw new Error('外壳资源必须是普通文件');
        fs.copyFileSync(source, path.join(output, asset));
    }
    buildRosmarin(path.join(output, 'rosmarin'));
    buildNexus(path.join(output, 'nexus'));
    return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log('面板已构建', buildAll());
}
