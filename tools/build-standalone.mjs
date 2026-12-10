// Builds standalone/aether-ultra.html — a single self-contained page that runs the
// game with no web server (open it straight from disk in any browser tab).
//
//   node tools/build-standalone.mjs
//
// The Vite bundle and the 3 MB Natural Earth geography chunk are inlined as base64
// blob modules. The geography is a lazy dynamic import in the app, so its specifier is
// rewritten to a blob URL the page prepares up front.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dist = path.join(root, 'dist');
const assets = path.join(dist, 'assets');

console.log('building production bundle…');
execSync('npx vite build', { cwd: root, stdio: 'inherit' });

const entry = fs.readdirSync(assets).find((f) => /^index-.*\.js$/.test(f));
const geo = fs.readdirSync(assets).find((f) => /^land-10m-.*\.js$/.test(f));
if (!entry || !geo) throw new Error('expected bundle chunks not found in dist/assets');

// 1. point the lazy geography import at a blob URL provided by the page shim
const entryPath = path.join(assets, entry);
let src = fs.readFileSync(entryPath, 'utf8');
const spec = './' + geo;
if (src.includes('import(`' + spec + '`)')) {
  src = src.replace('import(`' + spec + '`)', 'import(/* @vite-ignore */ window.__SAMMY_ASSETS.get("' + geo + '"))');
} else {
  throw new Error('geography import site not found — Vite output shape changed');
}
fs.writeFileSync(entryPath, src);
fs.writeFileSync(path.join(assets, geo), fs.readFileSync(path.join(assets, geo)));

// 2. inline everything into the HTML shell
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const b64 = (p) => fs.readFileSync(p).toString('base64');
const shim =
  '<script>\n' +
  'const __g=URL.createObjectURL(new Blob([atob("' + b64(path.join(assets, geo)) + '")],{type:"text/javascript"}));\n' +
  'window.__SAMMY_ASSETS=new Map([["' + geo + '",__g]]);\n' +
  'const __e=URL.createObjectURL(new Blob([atob("' + b64(entryPath) + '")],{type:"text/javascript"}));\n' +
  '</script>\n' +
  '<script type="module">import(__e);</script>\n' +
  '<script>\n' +
  "window.addEventListener('error',function(e){var d=document.createElement('div');" +
  "d.style.cssText='position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:10px 14px;background:#200;color:#fbb;font:12px monospace;white-space:pre-wrap';" +
  "d.textContent='Error: '+(e.message||e.error)+'\\n'+(e.filename||'')+':'+(e.lineno||'');" +
  'document.body.appendChild(d);});\n' +
  '</script>';

const tag = '<script type="module" crossorigin src="/assets/' + entry + '"></script>';
if (!html.includes(tag)) throw new Error('entry script tag not found in dist/index.html');
const out = html.replace(tag, shim);

const outDir = path.join(root, 'standalone');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'aether-ultra.html');
fs.writeFileSync(outFile, out);
console.log('wrote', path.relative(root, outFile), (fs.statSync(outFile).size / 1e6).toFixed(2) + ' MB');
