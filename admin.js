import { fileTypes, money } from './catalog.js?v=a9e68eadbc54';
import { api, apiOrigin, jsonRequest } from './api.js?v=a9e68eadbc54';

const $ = (id) => document.getElementById(id);
let revision;
let operator;
let demoToken;
const pendingSignInKey = 'bannerworks.pendingAdminSignIn';
const labels = { minWidth: 'Minimum width (m)', maxWidth: 'Maximum width (m)', minHeight: 'Minimum height (m)', maxHeight: 'Maximum height (m)' };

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

function status(message, error = false) {
  $('admin-status').textContent = message;
  $('admin-status').hidden = !message;
  $('admin-status').classList.toggle('error', error);
}

function field(labelText, value, properties = {}) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  Object.assign(input, { value, ...properties });
  label.append(labelText, input);
  return label;
}

function appendItem(parent, item, minRate) {
  const row = document.createElement('div');
  row.className = 'admin-row';
  row.dataset.key = item.id;
  const active = field('Active', '', { name: 'active', type: 'checkbox', checked: item.active });
  active.className = 'check-label';
  active.prepend(active.lastChild);
  row.append(
    field('Name', item.name, { name: 'name', required: true, maxLength: 70 }),
    field('Description', item.description, { name: 'description', maxLength: 140 }),
    field('USD', item.rate === null ? '' : (item.rate / 100).toFixed(2), { name: 'rate', type: 'number', min: minRate, max: 10000, step: 0.01, required: true }),
    active,
  );
  parent.append(row);
}

function renderCatalog(config) {
  revision = config.revision;
  for (const group of ['materials', 'finishing']) {
    $(group).replaceChildren();
    for (const item of config[group]) appendItem($(group), item, group === 'materials' ? 0.01 : 0);
  }
  $('size-limits').replaceChildren(...Object.entries(labels).map(([key, label]) =>
    field(label, config.limits[key], { name: key, type: 'number', min: 0.001, max: 100, step: 0.001, required: true })));
  $('max-file').value = config.upload.maxMb;
  $('formats').replaceChildren(...Object.entries(fileTypes).map(([key, type]) => {
    const label = field(type.label, key, { type: 'checkbox', checked: config.upload.formats.includes(key) });
    label.prepend(label.lastChild);
    return label;
  }));
}

function addItem(group, minRate) {
  if ($(group).children.length >= 30) return status('You can configure up to 30 options per section.', true);
  appendItem($(group), { id: crypto.randomUUID(), name: '', description: '', rate: null, active: true }, minRate);
  $(group).lastElementChild.querySelector('input').focus();
}

function collectItems(group) {
  return Array.from($(group).children, (row) => ({
    id: row.dataset.key,
    name: row.querySelector('[name=name]').value,
    description: row.querySelector('[name=description]').value,
    rate: Math.round(Number(row.querySelector('[name=rate]').value) * 100),
    active: row.querySelector('[name=active]').checked,
  }));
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
$('add-material').addEventListener('click', () => addItem('materials', 0.01));
$('add-finishing').addEventListener('click', () => addItem('finishing', 0));
$('refresh-orders').addEventListener('click', () => loadOrders().catch((error) => status(error.message, true)));
$('settings').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('save-catalog');
  button.disabled = true;
  status('');
  try {
    const limits = Object.fromEntries(Array.from($('size-limits').querySelectorAll('input'), (input) => [input.name, input.value]));
    const formats = Array.from($('formats').querySelectorAll('input:checked'), (input) => input.value);
    const data = {
      revision,
      materials: collectItems('materials'),
      finishing: collectItems('finishing'),
      limits,
      upload: { maxMb: Number($('max-file').value), formats },
    };
    renderCatalog(await adminApi('/admin/catalog', jsonRequest('PUT', data)));
    status('Catalog saved. Shoppers will see the updated settings.');
  } catch (error) {
    status(error.message, true);
    if (error.status === 401) showAdmin(false);
  } finally {
    button.disabled = false;
  }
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
