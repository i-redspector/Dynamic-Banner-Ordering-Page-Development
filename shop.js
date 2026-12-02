import { allowedFileText, areaText, money, quote, validateFile } from './catalog.js?v=a9e68eadbc54';
import { api } from './api.js?v=a9e68eadbc54';

const $ = (id) => document.getElementById(id);
const width = $('width');
const height = $('height');
const material = $('material');
const quantity = $('quantity');
const fileInput = $('file');
const notes = $('notes');
const finishes = $('finish-list');
const checkout = $('checkout');
const drop = $('drop');
let catalog;
let mode;
let file;
let artType = 'artwork';
let orderPrice;
let checkoutKey;

function showMessage(id, message) {
  $(id).hidden = !message;
  $(id).textContent = message || '';
}

function specs() {
  return {
    width: width.value,
    height: height.value,
    material: material.value,
    quantity: quantity.value,
    finishing: Array.from(finishes.querySelectorAll('input:checked'), (input) => input.value),
  };
}

function updatePrice() {
  if (!catalog) return;
  const selected = catalog.materials.find((item) => item.id === material.value);
  $('material-hint').textContent = selected ? [selected.description, money(selected.rate) + ' / m²'].filter(Boolean).join(' · ') : '';
  try {
    orderPrice = quote(catalog, specs());
    $('base-label').textContent = 'Print · ' + areaText(orderPrice.area) + ' m²' + (orderPrice.quantity > 1 ? ' × ' + orderPrice.quantity : '');
    $('base-price').textContent = money(orderPrice.print);
    $('finish-price').textContent = orderPrice.finish ? money(orderPrice.finish) : '—';
    $('total').textContent = money(orderPrice.total);
    $('live-total').textContent = money(orderPrice.total);
    $('checkout-button').disabled = mode === 'closed';
    showMessage('builder-error', '');
  } catch (error) {
    orderPrice = null;
    $('base-label').textContent = 'Print';
    for (const id of ['base-price', 'finish-price', 'total', 'live-total']) $(id).textContent = '—';
    $('checkout-button').disabled = true;
    showMessage('builder-error', error.message);
  }
}

function renderCatalog(data) {
  const prior = specs();
  const initial = !catalog;
  ({ catalog, mode } = data);
  const { minWidth, maxWidth, minHeight, maxHeight } = catalog.limits;
  Object.assign(width, { min: minWidth, max: maxWidth });
  Object.assign(height, { min: minHeight, max: maxHeight });
  if (initial) {
    width.value = Math.min(Math.max(2, minWidth), maxWidth);
    height.value = Math.min(Math.max(1, minHeight), maxHeight);
  }
  $('limits').textContent = 'Width ' + minWidth + '–' + maxWidth + ' m · Height ' + minHeight + '–' + maxHeight + ' m';
  material.replaceChildren(...catalog.materials.map((item) => new Option(item.name, item.id)));
  if (catalog.materials.some((item) => item.id === prior.material)) material.value = prior.material;
  finishes.replaceChildren(...catalog.finishing.map((item) => {
    const label = document.createElement('label');
    label.className = 'finish-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = item.id;
    checkbox.checked = prior.finishing.includes(item.id);
    const name = document.createElement('span');
    name.textContent = item.name;
    const rate = document.createElement('span');
    rate.className = 'finish-rate';
    rate.textContent = item.rate ? '+' + money(item.rate) + ' each' : 'Included';
    if (item.description) label.title = item.description;
    label.append(checkbox, name, rate);
    return label;
  }));
  if (!catalog.finishing.length) finishes.textContent = 'Standard edges included.';
  fileInput.accept = catalog.upload.formats.flatMap((format) => format === 'jpg' ? ['.jpg', '.jpeg'] : ['.' + format]).join(',');
  $('file-rules').textContent = allowedFileText(catalog.upload) + ' · Up to ' + catalog.upload.maxMb + ' MB';
  $('payment-note').textContent = mode === 'demo' ? 'Demo checkout · No payment collected' :
    mode === 'stripe' ? 'Secure checkout powered by Stripe · Pickup order' : 'Online checkout is currently unavailable.';
  updatePrice();
}

let fileSelection = 0;
async function useFile(candidate) {
  const selection = ++fileSelection;
  file = null;
  checkoutKey = null;
  fileInput.value = '';
  $('selected-file').hidden = true;
  showMessage('file-error', '');
  if (!candidate || !catalog) return;
  try {
    await validateFile(candidate, catalog.upload);
    if (selection !== fileSelection) return;
    file = candidate;
    $('file-name').textContent = candidate.name;
    $('selected-file').hidden = false;
  } catch (error) {
    if (selection === fileSelection) showMessage('file-error', error.message);
  }
}

for (const button of document.querySelectorAll('[data-art]')) {
  button.addEventListener('click', () => {
    artType = button.dataset.art;
    checkoutKey = null;
    for (const candidate of document.querySelectorAll('[data-art]')) {
      candidate.setAttribute('aria-pressed', String(candidate === button));
    }
    $('notes-label').hidden = artType !== 'guidelines';
    $('file-prompt').textContent = artType === 'guidelines' ? 'Attach guidelines' : 'Choose a file';
    showMessage('file-error', '');
  });
}
fileInput.addEventListener('change', () => useFile(fileInput.files[0]));
$('remove-file').addEventListener('click', () => useFile());
for (const event of ['dragenter', 'dragover']) {
  drop.addEventListener(event, (ev) => { ev.preventDefault(); drop.classList.add('drag'); });
}
drop.addEventListener('dragleave', (event) => {
  if (!drop.contains(event.relatedTarget)) drop.classList.remove('drag');
});
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('drag');
  if (event.dataTransfer.files.length !== 1) {
    useFile();
    showMessage('file-error', 'Choose one file for this order.');
    return;
  }
  useFile(event.dataTransfer.files[0]);
});
$('builder-form').addEventListener('input', () => { checkoutKey = null; updatePrice(); });
quantity.addEventListener('input', () => { checkoutKey = null; updatePrice(); });
$('checkout-form').addEventListener('input', () => { checkoutKey = null; });
$('builder-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!orderPrice || mode === 'closed') return;
  if (!file && (artType === 'artwork' || !notes.value.trim())) {
    showMessage('file-error', artType === 'artwork' ? 'Add your finished artwork.' : 'Attach a file or add production notes.');
    (artType === 'artwork' ? fileInput : notes).focus();
    return;
  }
  showMessage('file-error', '');
  showMessage('checkout-error', '');
  $('checkout-details').textContent = orderPrice.width + ' × ' + orderPrice.height + ' m · ' + orderPrice.material.name + ' · Qty ' + orderPrice.quantity;
  $('checkout-total').textContent = money(orderPrice.total);
  $('place-order').textContent = mode === 'demo' ? 'Place demo order' : 'Continue to Stripe';
  $('checkout-note').textContent = mode === 'demo' ? 'Use sample contact details and artwork.' : 'Payment is completed on Stripe.';
  checkout.showModal();
});

const closeCheckout = $('close-checkout');
closeCheckout.addEventListener('click', () => checkout.close());
checkout.addEventListener('cancel', (event) => { if (closeCheckout.disabled) event.preventDefault(); });
$('close-receipt').addEventListener('click', () => $('receipt').close());

function receipt(order, status) {
  $('receipt-heading').textContent = status === 'paid' ? 'Payment received' :
    status === 'demo' ? 'Demo order received' : 'Payment pending';
  $('receipt-message').textContent = 'Order ' + order.id + ' · ' + money(order.total) + '. ' +
    (status === 'demo' ? 'The order was saved without a charge.' : status === 'paid' ? 'Your order is confirmed.' : 'Payment is still being confirmed. Check this page shortly.');
  $('receipt').showModal();
}

$('checkout-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('place-order');
  if (button.disabled) return;
  button.disabled = closeCheckout.disabled = true;
  showMessage('checkout-error', '');
  checkoutKey ||= crypto.randomUUID();
  const payload = new FormData();
  payload.set('order', JSON.stringify({
    ...specs(),
    revision: catalog.revision,
    expectedTotal: orderPrice.total,
    key: checkoutKey,
    name: $('customer-name').value,
    email: $('customer-email').value,
    artType,
    notes: artType === 'guidelines' ? notes.value : '',
  }));
  if (file) payload.set('file', file);
  try {
    const order = await api('/checkout', { method: 'POST', body: payload });
    if (order.checkoutUrl) {
      location.assign(order.checkoutUrl);
      return;
    }
    checkout.close();
    useFile();
    notes.value = '';
    receipt(order, order.status);
  } catch (error) {
    if (error.status === 409) {
      try {
        renderCatalog(await api('/catalog'));
        checkoutKey = null;
        checkout.close();
        showMessage('builder-error', 'The catalog changed. Review the updated configuration and total.');
      } catch {
        showMessage('checkout-error', error.message);
      }
    } else {
      showMessage('checkout-error', error.message);
    }
  } finally {
    button.disabled = closeCheckout.disabled = false;
  }
});

try {
  renderCatalog(await api('/catalog'));
} catch (error) {
  showMessage('builder-error', error.message);
}
const params = new URLSearchParams(location.search);
if (params.has('order') && params.has('receipt')) {
  try {
    const order = await api('/receipt?' + params);
    receipt(order, order.status);
    if (['paid', 'demo'].includes(order.status)) history.replaceState({}, '', location.pathname);
  } catch (error) {
    showMessage('builder-error', error.message);
  }
} else if (params.has('cancelled')) {
  showMessage('builder-error', 'Payment was cancelled. Configure a new order when you are ready.');
  history.replaceState({}, '', location.pathname);
}
