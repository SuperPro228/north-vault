import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
await mkdir('dist', { recursive: true });
await mkdir('native/generated', { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife',
  target: ['es2022'], outfile: 'dist/app.js', legalComments: 'eof' });
await copyFile('src/index.html', 'dist/index.html');
await copyFile('src/style.css', 'dist/style.css');
function literal(buffer) {
  const lines = [];
  for (let i = 0; i < buffer.length; i += 64) {
    lines.push('"' + Array.from(buffer.subarray(i, i + 64), b => '\\x' + b.toString(16).padStart(2, '0')).join('') + '"');
  }
  return lines.join('\n');
}
const assets = [['html', 'index.html'], ['js', 'app.js'], ['css', 'style.css']];
let header = '#pragma once\n';
for (const [name, file] of assets) {
  header += 'static const char asset_' + name + '[] =\n' + literal(await readFile('dist/' + file)) + ';\n';
}
await writeFile('native/generated/assets.h', header);
console.log('Web build and embedded C++ assets ready.');
