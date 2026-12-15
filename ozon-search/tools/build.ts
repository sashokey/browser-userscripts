import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build, formatMessages } from 'esbuild';
import { minify } from 'terser';
import ts from 'typescript';

const name = 'ozon-search';
const root = new URL('../', import.meta.url);
const source = await readFile(new URL(name + '.src.ts', root), 'utf8');
const metadata = source.match(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/)?.[0];
if (metadata === undefined || metadata === '') throw new Error('Missing userscript metadata');
const compiled = await build({
  entryPoints: [fileURLToPath(new URL(name + '.src.ts', root))],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  legalComments: 'none',
  treeShaking: true,
  logLevel: 'silent'
});
if (compiled.warnings.length > 0) {
  const messages = await formatMessages(compiled.warnings, { kind: 'warning' });
  throw new Error('esbuild warnings:\n' + messages.join('\n'));
}
const code = compiled.outputFiles[0]?.text;
if (code === undefined || code === '') throw new Error('Compilation produced no executable code');
new Script(code);
const result = await minify(code, { compress: { passes: 10 }, mangle: true, format: { comments: false } });
if (result.code === undefined || result.code === '') throw new Error('Minification produced no executable code');
const output = metadata + '\n' + result.code + '\n';
new Script(output);
await mkdir(new URL('.build/', root), { recursive: true });
const script = ts.createSourceFile(name + '.js', code, ts.ScriptTarget.ES2022);
const readable = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(script);
if (readable.trim() === '') throw new Error('Compilation produced no readable code');
const debug = metadata + '\n' + readable;
new Script(debug);
await writeFile(new URL('.build/' + name + '.js', root), debug);
const target = new URL(name + '.user.js', root);
if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== output) throw new Error('Regenerate the shipped userscript with npm run build');
} else await writeFile(target, output);
