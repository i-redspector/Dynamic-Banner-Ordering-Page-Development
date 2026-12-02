import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const backend = new URL(process.argv[2]);
if (backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash || backend.username || backend.password) {
  throw new Error('Pass the HTTPS origin of the demo backend as the first argument.');
}

const destination = 'dist/pages/';
const files = ['styles.css', 'api.js', 'banner.webp'];
const config = [
  '<meta name="banner-api-origin" content="' + backend.origin + '">',
  '<meta name="referrer" content="same-origin">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src ' + backend.origin + '; base-uri \'none\'; form-action \'self\'">',
];
async function page(file, prefix, adminHref) {
  const source = await readFile('public/' + file, 'utf8');
  return source
    .replace('<head>', '<head>\n    ' + config.join('\n    '))
    .replace('href="/signin-with-chatgpt?return_to=%2Fadmin"', 'href="#sign-in"')
    .replace(/(href|src)="\/([^"/]*)"/g, (_, attribute, path) => {
      const href = path === 'admin' ? adminHref : prefix + path;
      return attribute + '="' + href + '"';
    });
}

async function copyModule(file) {
  const source = await readFile('public/' + file, 'utf8');
  await writeFile(destination + file, source.replace("'./catalog.mjs'", "'./catalog.js'"));
}

await mkdir(destination + 'admin', { recursive: true });
await Promise.all([
  writeFile(destination + 'index.html', await page('index.html', './', './admin/')),
  writeFile(destination + 'admin/index.html', await page('admin.html', '../', './')),
  copyModule('shop.js'),
  copyModule('admin.js'),
  writeFile(destination + '.nojekyll', ''),
  copyFile('src/catalog.mjs', destination + 'catalog.js'),
  ...files.map((file) => copyFile('public/' + file, destination + file)),
]);
