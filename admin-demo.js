import { allowedFileText, money, quote, sampleCatalog, validateCatalog } from './catalog.js?v=d2f488dc4098';
import { mountCatalogEditor, status } from './catalog-editor.js?v=d2f488dc4098';

const $ = (id) => document.getElementById(id);
const storageKey = 'bannerworks.reviewerCatalog.v1';

function readDemo() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey));
    if (stored && Number.isSafeInteger(stored.revision) && stored.revision >= 0) {
      return { ...validateCatalog(stored), revision: stored.revision };
    }
  } catch {
    // A browser may block storage or have an old demo configuration.
  }
  return structuredClone(sampleCatalog);
}

let catalog = readDemo();
const preview = $('preview-form');
const material = preview.elements.namedItem('material');
const finishing = $('preview-finishing');

function calculatePreview() {
  const input = new FormData(preview);
  const error = $('preview-error');
  try {
    $('preview-total').value = money(quote(catalog, {
      width: input.get('width'), height: input.get('height'),
      material: input.get('material'), quantity: input.get('quantity'),
      finishing: input.getAll('preview-finish'),
    }).total);
    error.hidden = true;
  } catch (problem) {
    $('preview-total').value = '—';
    error.textContent = problem.message;
    error.hidden = false;
  }
}

function renderPreview() {
  const previousMaterial = material.value;
  const previousFinishing = new Set(new FormData(preview).getAll('preview-finish'));
  material.replaceChildren(...catalog.materials.filter((item) => item.active).map((item) => new Option(item.name, item.id)));
  if (Array.from(material.options).some((item) => item.value === previousMaterial)) material.value = previousMaterial;
  const options = catalog.finishing.filter((item) => item.active).map((item) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    Object.assign(input, { type: 'checkbox', name: 'preview-finish', value: item.id, checked: previousFinishing.has(item.id) });
    label.append(input, item.name);
    return label;
  });
  const legend = finishing.querySelector('legend');
  finishing.replaceChildren(legend, ...options);
  finishing.hidden = !options.length;
  $('preview-artwork').textContent = 'Artwork accepted · ' + allowedFileText(catalog.upload) + ' · Up to ' + catalog.upload.maxMb + ' MB';
  calculatePreview();
}

const renderCatalog = mountCatalogEditor({
  save(data) {
    const validated = { ...validateCatalog(data), revision: catalog.revision + 1 };
    try { sessionStorage.setItem(storageKey, JSON.stringify(validated)); } catch { /* Keep the demo usable in memory. */ }
    catalog = validated;
    renderPreview();
    return catalog;
  },
  success: 'Demo settings saved. The quote preview is up to date.',
});

preview.addEventListener('input', calculatePreview);
preview.addEventListener('submit', (event) => event.preventDefault());
$('reset-demo').addEventListener('click', () => {
  try { sessionStorage.removeItem(storageKey); } catch { /* The demo can run without browser storage. */ }
  catalog = structuredClone(sampleCatalog);
  preview.reset();
  renderCatalog(catalog);
  renderPreview();
  status('Sample settings restored.');
});
renderCatalog(catalog);
renderPreview();
$('settings').hidden = false;
$('quote-preview').hidden = false;
$('reset-demo').disabled = false;
