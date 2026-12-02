import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import worker from '../dist/server/index.js';

const dataDirectory = process.env.LOCAL_DATA_DIR || '.local';
const artworkDirectory = join(dataDirectory, 'artwork');
await mkdir(artworkDirectory, { recursive: true });
const sqlite = new DatabaseSync(join(dataDirectory, 'store.sqlite'));
sqlite.exec('PRAGMA journal_mode = WAL');
const tableExists = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
for (const [table, migration] of [['catalog', '0000_catalog_orders'], ['demo_admin_auth', '0001_demo_admin_auth']]) {
  if (!tableExists.get(table)) sqlite.exec(await readFile('drizzle/' + migration + '.sql', 'utf8'));
}

function prepared(sql, bindings = []) {
  const statement = sqlite.prepare(sql);
  return {
    bind: (...values) => prepared(sql, values),
    async first() { return statement.get(...bindings) ?? null; },
    async all() { return { results: statement.all(...bindings) }; },
    async run() { return { meta: { changes: Number(statement.run(...bindings).changes) } }; },
  };
}

function artworkPath(key) {
  if (!/^artwork\/[0-9a-f-]+$/.test(key)) throw new Error('Invalid artwork key');
  return join(dataDirectory, key);
}

const env = {
  DEMO_MODE: 'true',
  ...process.env,
  ADMIN_EMAIL: undefined,
  DB: { prepare: prepared },
  BUCKET: {
    async get(key) {
      const file = artworkPath(key);
      try { await stat(file); } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
      return { body: Readable.toWeb(createReadStream(file)) };
    },
    async put(key, file) { await writeFile(artworkPath(key), new Uint8Array(await file.arrayBuffer())); },
    async delete(key) { await rm(artworkPath(key), { force: true }); },
  },
};
const port = Number(process.env.PORT || 4173);
const origin = 'http://127.0.0.1:' + port;
createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = ['GET', 'HEAD'].includes(method) ? undefined : Readable.toWeb(incoming);
    const request = new Request(origin + incoming.url, { method, headers: incoming.headers, body, duplex: 'half' });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error.message);
    outgoing.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Bannerworks running at ' + origin));
