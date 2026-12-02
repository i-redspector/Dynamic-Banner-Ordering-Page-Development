import { fileTypes } from './catalog.js?v=d2f488dc4098';

const $ = (id) => document.getElementById(id);
let revision;
const labels = { minWidth: 'Minimum width (m)', maxWidth: 'Maximum width (m)', minHeight: 'Minimum height (m)', maxHeight: 'Maximum height (m)' };

export function status(message, error = false) {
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


export function mountCatalogEditor({ save, success, onError = () => {} }) {
  $('add-material').addEventListener('click', () => addItem('materials', 0.01));
  $('add-finishing').addEventListener('click', () => addItem('finishing', 0));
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
      renderCatalog(await save(data));
      status(success);
    } catch (error) {
      status(error.message, true);
      onError(error);
    } finally {
      button.disabled = false;
    }
  });
  return renderCatalog;
}
