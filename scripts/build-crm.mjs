import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['src/crm/main.tsx'],
  bundle: true,
  write: false,
  target: 'es2020',
  outdir: 'crm-preview',
  minify: true,
  jsx: 'automatic',
  charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const content = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;
const html =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>NEXBODY CRM · 销售工作空间</title><style>' +
  content('.css') +
  '</style></head><body><div id="root"></div><script>' +
  content('.js').replace(/<\/script/gi, '<\\/script') +
  '</script></body></html>';
await writeFile(new URL('../public/admin/crm.html', import.meta.url), html);
console.log('Built public/admin/crm.html', Buffer.byteLength(html), 'bytes');
