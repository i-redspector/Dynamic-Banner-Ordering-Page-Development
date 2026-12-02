import { sampleCatalog, ValidationError, quote, validateCatalog, validateFile } from './catalog.mjs';
import { checkoutUrl, stripeEvent } from './stripe.mjs';
import { assets } from './assets.mjs';

const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cookieName = 'banner_admin';
const responseHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'Cache-Control': 'no-store',
};

const fail = (message, status) => { throw new ValidationError(message, status); };
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...responseHeaders, ...headers } });
const hex = (buffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
const hash = async (data) => hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? encoder.encode(data) : data));

async function readJson(request, cap = 128000) {
  const bytes = await cappedBody(request, cap);
  try { return JSON.parse(await bytes.text()); }
  catch { return fail('Invalid request data.'); }
}

async function cappedBody(request, cap) {
  if (Number(request.headers.get('Content-Length')) > cap) fail('The upload is too large.', 413);
  const reader = request.body?.getReader();
  if (!reader) fail('Request body is required.');
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > cap) {
      await reader.cancel().catch(() => {});
      fail('The upload is too large.', 413);
    }
    chunks.push(value);
  }
  return new Blob(chunks);
}

async function sign(payload, key) {
  const signingKey = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', signingKey, encoder.encode(payload)));
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function loginCookie(request, value, ttl) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return cookieName + '=' + value + '; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=' + ttl + secure;
}

function isSiteOwner(request, env) {
  const expected = env.ADMIN_EMAIL?.trim().toLowerCase();
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  return Boolean(expected && email === expected && request.headers.get('oai-authenticated-user-id'));
}

async function operator(request, env) {
  if (isSiteOwner(request, env)) return 'platform';
  const key = env.ADMIN_KEY;
  const session = (request.headers.get('cookie') || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(cookieName + '='));
  if (!session || typeof key !== 'string' || key.length < 32) return null;
  const [payload, signature] = session.slice(cookieName.length + 1).split('.');
  if (!/^[0-9]{10}$/.test(payload || '') || !/^[0-9a-f]{64}$/.test(signature || '')) return null;
  if (Number(payload) <= Date.now() / 1000) return null;
  return equal(signature, await sign(payload, key)) ? 'local' : null;
}

async function readCatalog(db) {
  const row = await db.prepare('SELECT revision, details FROM catalog WHERE id = 1').first();
  return row ? { ...JSON.parse(row.details), revision: row.revision } : sampleCatalog;
}

function checkoutMode(env) {
  if (env.DEMO_MODE === 'true') return 'demo';
  return env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET ? 'stripe' : 'closed';
}

async function publicCatalog(env) {
  const catalog = await readCatalog(env.DB);
  return json({
    catalog: {
      ...catalog,
      materials: catalog.materials.filter((item) => item.active),
      finishing: catalog.finishing.filter((item) => item.active),
    },
    mode: checkoutMode(env),
  });
}

async function admin(request, env, pathname) {
  const method = request.method;
  const db = env.DB;
  if (pathname === '/api/admin/session' && method === 'GET') {
    return json({ operator: await operator(request, env), siteLogin: Boolean(env.ADMIN_EMAIL), keyLogin: Boolean(env.ADMIN_KEY) });
  }
  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32) fail('Access-key sign-in is unavailable.', 403);
    const data = await readJson(request, 2048);
    if (typeof data?.key !== 'string' || !equal(await hash(data.key), await hash(env.ADMIN_KEY))) fail('Invalid access key.', 401);
    const ttl = 14400;
    const payload = String(Math.floor(Date.now() / 1000) + ttl);
    return json({ ok: true }, 200, { 'Set-Cookie': loginCookie(request, payload + '.' + await sign(payload, env.ADMIN_KEY), ttl) });
  }
  if (pathname === '/api/admin/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': loginCookie(request, '', 0) });
  }
  if (!(await operator(request, env))) fail('Sign in to manage the store.', 401);
  if (pathname === '/api/admin/catalog' && method === 'GET') return json(await readCatalog(db));
  if (pathname === '/api/admin/catalog' && method === 'PUT') {
    const body = await readJson(request);
    const data = validateCatalog(body);
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) fail('Invalid catalog revision.');
    const revision = body.revision + 1;
    const result = body.revision === 0
      ? await db.prepare('INSERT OR IGNORE INTO catalog (id, revision, details) VALUES (1, 1, ?)').bind(JSON.stringify(data)).run()
      : await db.prepare('UPDATE catalog SET revision = ?, details = ? WHERE id = 1 AND revision = ?')
        .bind(revision, JSON.stringify(data), body.revision).run();
    if (!result.meta.changes) fail('This catalog changed in another session. Refresh before editing again.', 409);
    return json({ ...data, revision });
  }
  if (pathname === '/api/admin/orders' && method === 'GET') {
    const { results } = await db.prepare('SELECT id, status, details, file_key, created_at FROM orders ORDER BY created_at DESC LIMIT 100').all();
    return json(results.map(({ details, file_key, ...row }) => ({ ...row, details: JSON.parse(details), file_key: Boolean(file_key) })));
  }
  const fileMatch = pathname.match(/^\/api\/admin\/artwork\/([0-9a-f-]+)$/);
  if (fileMatch && method === 'GET') {
    const row = await db.prepare('SELECT details, file_key FROM orders WHERE id = ?').bind(fileMatch[1]).first();
    if (!row?.file_key) fail('Artwork was not found.', 404);
    const object = await env.BUCKET.get(row.file_key);
    if (!object) fail('Artwork was not found.', 404);
    const { fileName } = JSON.parse(row.details);
    const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 140) || 'artwork';
    return new Response(object.body, {
      headers: { ...responseHeaders, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + safe + '"' },
    });
  }
  return json({ error: 'Page not found.' }, 404);
}

function orderInput(data) {
  const name = typeof data?.name === 'string' ? data.name.trim() : '';
  const email = typeof data?.email === 'string' ? data.email.trim() : '';
  const notes = typeof data?.notes === 'string' ? data.notes.trim() : '';
  if (!name || name.length > 100) fail('Enter a valid name.');
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Enter a valid email address.');
  if (notes.length > 2000) fail('Artwork guidelines must be 2,000 characters or fewer.');
  if (!['artwork', 'guidelines'].includes(data.artType)) fail('Choose an artwork type.');
  if (typeof data.key !== 'string' || !uuid.test(data.key)) fail('Invalid checkout reference.');
  return { name, email, notes: data.artType === 'guidelines' ? notes : '', artType: data.artType };
}

async function orderResponse(row, env, url) {
  if (row.status !== 'pending') return json({ id: row.id, status: row.status, total: row.total });
  const redirect = await checkoutUrl(row, env, url.origin);
  return json({ id: row.id, status: row.status, total: row.total, checkoutUrl: redirect });
}

async function checkout(request, env, url) {
  const mode = checkoutMode(env);
  if (mode === 'closed') fail('Online checkout is currently unavailable.', 503);
  const catalog = await readCatalog(env.DB);
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.startsWith('multipart/form-data;')) fail('Send the order as a multipart form.');
  const bytes = await cappedBody(request, catalog.upload.maxMb * 1024 * 1024 + 65536);
  let form;
  let data;
  try {
    form = await new Response(bytes, { headers: { 'content-type': contentType } }).formData();
    data = JSON.parse(form.get('order'));
  } catch {
    fail('The artwork or order could not be read.');
  }
  const details = orderInput(data);
  const file = form.get('file');
  if (file !== null && !(file instanceof File)) fail('Invalid artwork upload.');
  if (!file && !details.notes) fail('Attach artwork or add production notes.');
  if (file && !env.BUCKET) fail('Artwork storage is temporarily unavailable.', 503);
  const fileMime = file ? await validateFile(file, catalog.upload) : null;
  const fingerprint = await hash(JSON.stringify({
    details,
    file: file ? [file.name, await hash(await file.arrayBuffer())] : null,
    specs: [data.width, data.height, data.quantity, data.material, data.finishing, data.revision, data.expectedTotal],
  }));
  const db = env.DB;
  const key = await hash(data.key);
  const lookup = () => db.prepare('SELECT * FROM orders WHERE checkout_key = ?').bind(key).first();
  const existing = await lookup();
  if (existing) {
    if (existing.fingerprint !== fingerprint) fail('This checkout reference was already used.', 409);
    return orderResponse(existing, env, url);
  }
  if (data.revision !== catalog.revision) fail('The catalog changed. Review the updated total.', 409);
  const price = quote(catalog, data);
  if (data.expectedTotal !== price.total) fail('Review the updated total before ordering.', 409);
  if (mode === 'stripe' && (price.total < 50 || price.total > 99999999)) fail('Online payment supports totals from $0.50 to $999,999.99. Adjust your configuration.');
  const id = crypto.randomUUID();
  const fileKey = file ? 'artwork/' + id : null;
  if (file) await env.BUCKET.put(fileKey, file, { httpMetadata: { contentType: fileMime } });
  let result;
  try {
    result = await db.prepare(
      'INSERT OR IGNORE INTO orders (id, checkout_key, fingerprint, status, total, details, file_key) ' +
      'SELECT ?, ?, ?, ?, ?, ?, ? WHERE COALESCE((SELECT revision FROM catalog WHERE id = 1), 0) = ?'
    ).bind(id, key, fingerprint, mode === 'demo' ? 'demo' : 'pending', price.total,
      JSON.stringify({ ...details, quote: price, fileName: file?.name.slice(0, 200) }), fileKey, catalog.revision).run();
  } catch (error) {
    // A failed write response may have committed. A retry resolves it using checkout_key.
    console.error('Order insert did not return a result', id, error.message);
    throw error;
  }
  if (!result.meta.changes && fileKey) await env.BUCKET.delete(fileKey);
  const saved = await lookup();
  if (!saved) fail('The catalog changed. Review the updated total.', 409);
  if (saved.fingerprint !== fingerprint) fail('This checkout reference was already used.', 409);
  return orderResponse(saved, env, url);
}

async function receipt(env, url) {
  const id = url.searchParams.get('order');
  const token = url.searchParams.get('receipt');
  if (!uuid.test(id || '') || !/^[0-9a-f]{64}$/.test(token || '')) fail('Order not found.', 404);
  const order = await env.DB.prepare('SELECT id, status, total FROM orders WHERE id = ? AND checkout_key = ?').bind(id, token).first();
  if (!order) fail('Order not found.', 404);
  return json(order);
}

async function route(request, env, url, corsOrigin) {
    try {
      const method = request.method;
      const path = url.pathname;
      if (method === 'OPTIONS' && corsOrigin) {
        const allowedMethod = path === '/api/catalog' ? 'GET' : 'POST';
        if (request.headers.get('Access-Control-Request-Method') !== allowedMethod) {
          fail('Method is unavailable for the public demo.', 405);
        }
        return new Response(null, { status: 204, headers: { ...responseHeaders, 'Access-Control-Allow-Methods': allowedMethod } });
      }
      if (path === '/api/stripe/webhook' && method === 'POST') {
        const raw = await (await cappedBody(request, 128000)).text();
        await stripeEvent(request, env, raw, sign, equal);
        return json({ received: true });
      }
      if (!path.startsWith('/api/')) {
        const asset = assets[path] ?? (path === '/admin/' ? assets['/admin'] : undefined);
        if (!asset || !['GET', 'HEAD'].includes(method)) return new Response('Page not found.', { status: 404, headers: responseHeaders });
        const body = method === 'HEAD' ? null : asset.binary ? Uint8Array.from(atob(asset.body), (char) => char.charCodeAt(0)) : asset.body;
        return new Response(body, { headers: { ...responseHeaders, 'Content-Type': asset.type, 'Cache-Control': asset.binary ? 'public, max-age=86400' : 'no-cache' } });
      }
      if (!env.DB) fail('The order database is unavailable.', 503);
      if (['POST', 'PUT'].includes(method)) {
        const origin = request.headers.get('origin');
        if (origin !== url.origin && !(method === 'POST' && path === '/api/checkout' && corsOrigin)) {
          fail('This request must come from the storefront.', 403);
        }
      }
      if (path.startsWith('/api/admin/')) return await admin(request, env, path);
      if (path === '/api/catalog' && method === 'GET') return await publicCatalog(env);
      if (path === '/api/checkout' && method === 'POST') return await checkout(request, env, url);
      if (path === '/api/receipt' && method === 'GET') return await receipt(env, url);
      return json({ error: 'Page not found.' }, 404);
    } catch (error) {
      if (error instanceof ValidationError) return json({ error: error.message }, error.status);
      console.error(error.message);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const publicDemoRoute = ['/api/catalog', '/api/checkout'].includes(url.pathname);
    const origin = request.headers.get('Origin');
    const corsOrigin = publicDemoRoute && env.DEMO_MODE === 'true' && origin && origin === env.DEMO_STOREFRONT_ORIGIN ? origin : null;
    const response = await route(request, env, url, corsOrigin);
    if (publicDemoRoute) response.headers.append('Vary', 'Origin');
    if (corsOrigin) response.headers.set('Access-Control-Allow-Origin', corsOrigin);
    return response;
  },
};
