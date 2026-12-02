import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const backend = new URL(process.argv[2]);
if (backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash || backend.username || backend.password) {
  throw new Error('Pass the HTTPS origin of the demo backend as the first argument.');
}

const destination = 'dist/pages/';
const files = ['styles.css', 'api.js', 'banner.webp'];
const source = await readFile('public/index.html', 'utf8');
const shop = await readFile('public/shop.js', 'utf8');
const config = [
  '<meta name="banner-api-origin" content="' + backend.origin + '">',
  '<meta name="referrer" content="same-origin">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src ' + backend.origin + '; base-uri \'none\'; form-action \'self\'">',
];
const page = source
  .replace('<head>', '<head>\n    ' + config.join('\n    '))
  .replace('href="/admin"', 'href="' + backend.origin + '/admin"')
  .replace(/(href|src)="\/([^"/]*)"/g, (_, attribute, path) => attribute + '="./' + path + '"');

await mkdir(destination, { recursive: true });
await Promise.all([
  writeFile(destination + 'index.html', page),
  writeFile(destination + 'shop.js', shop.replace("'./catalog.mjs'", "'./catalog.js'")),
  writeFile(destination + '.nojekyll', ''),
  copyFile('src/catalog.mjs', destination + 'catalog.js'),
  ...files.map((file) => copyFile('public/' + file, destination + file)),
]);
