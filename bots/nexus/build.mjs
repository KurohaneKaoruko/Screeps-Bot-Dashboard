import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicFiles } from './assets.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));

export function buildNexus(output = path.join(directory, 'dist')) {
    const published = name => name.replace(/\.mjs$/, '-data.js');
    if (new Set(publicFiles.map(published)).size !== publicFiles.length) throw new Error('静态资源同名');
    const modules = publicFiles.filter(name => name.endsWith('.mjs'));
    const files = new Map();
    for (const name of publicFiles) {
        const source = path.join(directory, name);
        if (!fs.lstatSync(source).isFile()) throw new Error('发布清单仅允许普通文件');
        const dest = published(name);
        if (!name.endsWith('.js') && !name.endsWith('.mjs')) {
            files.set(dest, fs.readFileSync(source));
            continue;
        }
        let js = fs.readFileSync(source, 'utf8');
        for (const file of modules) js = js.replaceAll('./' + file, './' + published(file));
        files.set(dest, js);
    }
    if (fs.existsSync(output) && !fs.lstatSync(output).isDirectory()) throw new Error('输出目录无效');
    fs.rmSync(output, { recursive: true, force: true });
    fs.mkdirSync(output, { recursive: true });
    for (const [name, data] of files) fs.writeFileSync(path.join(output, name), data);
    return output;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    console.log('Nexus 面板已生成', buildNexus());
}
