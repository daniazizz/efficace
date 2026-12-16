// Construit l'app (Preact) puis le Worker Pages (_worker.js) avec tous les fichiers embarqués.
import { build } from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('dist', { recursive: true });
const app = await build({ entryPoints: ['app/main.tsx'], bundle: true, minify: true, write: false, outdir: 'out', format: 'iife', target: 'es2019',
  jsx: 'automatic', jsxImportSource: 'preact', loader: { '.css': 'css' }, define: { 'process.env.NODE_ENV': '"production"' } });
const js = app.outputFiles.find(f => f.path.endsWith('.js')).text;
const css = app.outputFiles.find(f => f.path.endsWith('.css')).text;
const html = fs.readFileSync('public/index.html', 'utf8').replace('/*CSS*/', () => css).replace('<script>/*JS*/</script>', () => `<script>${js.replace(/<\/script/g, '<\\/script')}</script>`);

const png = (name) => fs.readFileSync(`public/icons/${name}.png`).toString('base64');
const assets = {
  '/index.html': { type: 'text/html; charset=utf-8', body: html },
  '/manifest.webmanifest': { type: 'application/manifest+json', body: fs.readFileSync('public/manifest.webmanifest', 'utf8') },
  '/sw.js': { type: 'text/javascript; charset=utf-8', body: fs.readFileSync('public/sw.js', 'utf8') },
  '/apple-touch-icon.png': { type: 'image/png', b64: true, body: png('apple-touch-icon') },
  '/icon-192.png': { type: 'image/png', b64: true, body: png('icon-192') },
  '/icon-512.png': { type: 'image/png', b64: true, body: png('icon-512') },
  '/icon-maskable-512.png': { type: 'image/png', b64: true, body: png('icon-maskable-512') },
  '/favicon.ico': { type: 'image/png', b64: true, body: png('favicon') },
};
fs.writeFileSync('worker/assets.generated.ts', `export const ASSETS: Record<string, { type: string; body: string; b64?: boolean }> = ${JSON.stringify(assets)};\n`);
await build({ entryPoints: ['worker/index.ts'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: 'dist/_worker.js' });
fs.writeFileSync('dist/index.html', html);
console.log('app js', (js.length / 1024).toFixed(1), 'KB · css', (css.length / 1024).toFixed(1), 'KB · worker', (fs.statSync('dist/_worker.js').size / 1024).toFixed(1), 'KB');
