import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const backend = new URL(process.argv[2]);
if (backend.protocol !== 'https:' || backend.pathname !== '/' || backend.search || backend.hash || backend.username || backend.password) {
  throw new Error('Pass the HTTPS origin of the demo backend as the first argument.');
}

const destination = 'dist/pages/';
const files = ['styles.css', 'api.js', 'banner.webp'];
const modules = ['shop.js', 'admin-demo.js', 'catalog-editor.js'];
const scriptFiles = [...modules.map((file) => 'public/' + file), 'public/api.js', 'src/catalog.mjs'];
const version = createHash('sha256').update((await Promise.all(scriptFiles.map((file) => readFile(file, 'utf8')))).join('\n')).digest('hex').slice(0, 12);
const scriptURL = (path) => path + '?v=' + version;
const editor = await readFile('public/catalog-editor.html', 'utf8');

async function page(file, prefix, adminHref, sandbox = false) {
  const source = await readFile('public/' + file, 'utf8');
  const connection = sandbox ? "'none'" : backend.origin;
  const formAction = sandbox ? "'none'" : "'self'";
  const config = [
    '<meta name="referrer" content="same-origin">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src ' + connection + '; base-uri \'none\'; form-action ' + formAction + '">',
  ];
  if (!sandbox) config.push('<meta name="banner-api-origin" content="' + backend.origin + '">');
  return source
    .replace('<head>', '<head>\n    ' + config.join('\n    '))
    .replace('      <!-- catalog-editor -->', () => editor.trimEnd())
    .replace(/(href|src)="\/([^"/]*)"/g, (_, attribute, path) => {
      const href = path === 'admin' ? adminHref : prefix + (path.endsWith('.js') ? scriptURL(path) : path);
      return attribute + '="' + href + '"';
    });
}

async function copyModule(file) {
  const source = await readFile('public/' + file, 'utf8');
  const module = source
    .replace("'./catalog.mjs'", "'" + scriptURL('./catalog.js') + "'")
    .replace("'./api.js'", "'" + scriptURL('./api.js') + "'")
    .replace("'./catalog-editor.js'", "'" + scriptURL('./catalog-editor.js') + "'");
  await writeFile(destination + file, module);
}

await mkdir(destination + 'admin', { recursive: true });
await Promise.all([
  writeFile(destination + 'index.html', await page('index.html', './', './admin/')),
  writeFile(destination + 'admin/index.html', await page('admin-demo.html', '../', './', true)),
  ...modules.map(copyModule),
  writeFile(destination + '.nojekyll', ''),
  copyFile('src/catalog.mjs', destination + 'catalog.js'),
  ...files.map((file) => copyFile('public/' + file, destination + file)),
]);
