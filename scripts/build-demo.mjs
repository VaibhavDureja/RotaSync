import { copyFile, cp, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../public/', import.meta.url));
const target = fileURLToPath(new URL('../dist/', import.meta.url));
const index = new URL('../dist/index.html', import.meta.url);

await cp(source, target, { recursive: true });
await copyFile(new URL('../LICENSE', import.meta.url), new URL('../dist/LICENSE', import.meta.url));
const html = await readFile(index, 'utf8');
await writeFile(index, html.replace('<html lang="en-GB">', '<html lang="en-GB" data-offline-demo>'));
console.log('Built the browser demo in dist/');
