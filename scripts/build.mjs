import { build } from 'esbuild';
import { mkdir, readFile } from 'node:fs/promises';

const files = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/admin': ['public/admin.html', 'text/html; charset=utf-8'],
  '/styles.css': ['public/styles.css', 'text/css; charset=utf-8'],
  '/shop.js': ['public/shop.js', 'text/javascript; charset=utf-8'],
  '/admin.js': ['public/admin.js', 'text/javascript; charset=utf-8'],
  '/catalog-editor.js': ['public/catalog-editor.js', 'text/javascript; charset=utf-8'],
  '/api.js': ['public/api.js', 'text/javascript; charset=utf-8'],
  '/catalog.mjs': ['src/catalog.mjs', 'text/javascript; charset=utf-8'],
  '/banner.webp': ['public/banner.webp', 'image/webp'],
};

const editor = await readFile('public/catalog-editor.html', 'utf8');
const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([path, [file, type]]) => {
  const binary = type.startsWith('image/');
  const source = (await readFile(file)).toString(binary ? 'base64' : 'utf8').replace(/^\uFEFF/, '');
  const body = path === '/admin' ? source.replace('      <!-- catalog-editor -->', () => editor.trimEnd()) : source;
  return [path, { type, binary, body }];
})));

await mkdir('dist/server', { recursive: true });
await build({
  entryPoints: ['src/worker.mjs'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  plugins: [{
    name: 'embed-assets',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/assets\.mjs$/ }, () => ({ path: 'assets', namespace: 'banner-assets' }));
      builder.onLoad({ filter: /^assets$/, namespace: 'banner-assets' }, () => ({
        contents: 'export const assets = ' + JSON.stringify(assets),
        loader: 'js',
      }));
    },
  }],
});
