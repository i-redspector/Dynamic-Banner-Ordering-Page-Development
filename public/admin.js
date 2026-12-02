import { money } from './catalog.mjs';
import { api, apiOrigin, jsonRequest } from './api.js';
import { mountCatalogEditor, status } from './catalog-editor.js';

const $ = (id) => document.getElementById(id);
let revision;
let operator;
let demoToken;
const pendingSignInKey = 'bannerworks.pendingAdminSignIn';

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function startDemoSignIn() {
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
  const state = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = new URL('/api/admin/authorize', apiOrigin);
  url.searchParams.set('challenge', hex(new Uint8Array(digest)));
  url.searchParams.set('state', state);
  sessionStorage.setItem(pendingSignInKey, JSON.stringify({ state, verifier }));
  location.assign(url);
}

async function completeDemoSignIn() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has('state')) return;
  history.replaceState(null, '', location.pathname + location.search);
  const pending = JSON.parse(sessionStorage.getItem(pendingSignInKey) || 'null');
  sessionStorage.removeItem(pendingSignInKey);
  if (params.get('state') !== pending?.state) throw new Error('Sign-in expired. Use the sign-in button to try again.');
  if (params.get('error') === 'owner') throw new Error('Sign in using the account that owns this store.');
  const result = await api('/admin/exchange', jsonRequest('POST', {
    code: params.get('code'), verifier: pending.verifier,
  }));
  demoToken = result.token;
}

async function adminApi(path, options = {}, responseType) {
  const headers = new Headers(options.headers);
  if (demoToken) headers.set('Authorization', 'Bearer ' + demoToken);
  try {
    return await api(path, { ...options, headers }, responseType);
  } catch (error) {
    if (apiOrigin && error.status === 401) {
      demoToken = undefined;
      showAdmin(false);
    }
    throw error;
  }
}

function line(text) {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

async function loadOrders() {
  const orders = await adminApi('/admin/orders');
  $('orders').replaceChildren(...orders.map((order) => {
    const { id, status: paymentStatus, created_at: date, details, file_key: fileKey } = order;
    const { name, email, quote, notes, fileName } = details;
    const item = document.createElement('details');
    item.className = 'order-item';
    const summary = document.createElement('summary');
    summary.textContent = id + ' · ' + paymentStatus + ' · ' + money(quote.total);
    item.append(summary, line(new Date(date).toLocaleString() + ' · ' + name + ' · ' + email),
      line(quote.width + ' × ' + quote.height + ' m · ' + quote.material.name + ' · Qty ' + quote.quantity),
      line('Finishing: ' + (quote.finishing.map((option) => option.name).join(', ') || 'None')));
    if (notes) item.append(line(notes));
    if (fileKey) {
      const path = '/admin/artwork/' + encodeURIComponent(id);
      const control = document.createElement(apiOrigin ? 'button' : 'a');
      control.textContent = 'Download ' + fileName;
      if (apiOrigin) {
        control.type = 'button';
        control.className = 'text-button';
        control.addEventListener('click', async () => {
          control.disabled = true;
          try {
            const blob = await adminApi(path, {}, 'blob');
            const download = document.createElement('a');
            download.href = URL.createObjectURL(blob);
            download.download = fileName;
            download.click();
            setTimeout(() => URL.revokeObjectURL(download.href), 1000);
          } catch (error) {
            status(error.message, true);
          } finally {
            control.disabled = false;
          }
        });
      } else {
        control.href = '/api' + path;
      }
      item.append(control);
    }
    return item;
  }));
  if (!orders.length) $('orders').append(line('No orders yet.'));
}

function showAdmin(signedIn) {
  $('login').hidden = signedIn;
  for (const id of ['settings', 'orders-panel', 'logout']) $(id).hidden = !signedIn;
  if (!signedIn) $('orders').replaceChildren();
}

async function load() {
  try {
    const session = await adminApi('/admin/session');
    operator = session.operator;
    $('site-login').hidden = !session.siteLogin;
    $('key-login').hidden = !session.keyLogin;
    $('access-key').required = session.keyLogin;
    if (!operator) {
      showAdmin(false);
      if (!session.siteLogin && !session.keyLogin) status('Admin access must be configured for this deployment.', true);
      return;
    }
    renderCatalog(await adminApi('/admin/catalog'));
    showAdmin(true);
    loadOrders().catch((error) => status(error.message, true));
  } catch (error) {
    showAdmin(false);
    if (error.status !== 401) status(error.message, true);
  }
}

$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('login').querySelector('button');
  button.disabled = true;
  status('');
  try {
    await api('/admin/login', jsonRequest('POST', { key: $('access-key').value }));
    $('access-key').value = '';
    await load();
  } catch (error) {
    status(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  if (operator === 'platform') {
    window.top.location.href = '/signout-with-chatgpt?return_to=%2Fadmin';
    return;
  }
  try {
    await adminApi('/admin/logout', { method: 'POST' });
    demoToken = undefined;
    showAdmin(false);
    status('Signed out.');
  } catch (error) {
    status(error.message, true);
  }
});
$('refresh-orders').addEventListener('click', () => loadOrders().catch((error) => status(error.message, true)));
const renderCatalog = mountCatalogEditor({
  save: (data) => adminApi('/admin/catalog', jsonRequest('PUT', data)),
  success: 'Catalog saved. Shoppers will see the updated settings.',
  onError(error) { if (error.status === 401) showAdmin(false); },
});

if (apiOrigin) {
  const signIn = $('site-login');
  signIn.textContent = 'Sign in as owner';
  signIn.href = '#sign-in';
  signIn.addEventListener('click', (event) => {
    event.preventDefault();
    startDemoSignIn().catch((error) => status(error.message, true));
  });
  if (window.top !== window.self) {
    status('Open the admin link directly to sign in.', true);
  } else {
    await completeDemoSignIn().catch((error) => status(error.message, true));
    await load();
  }
} else {
  await load();
}
