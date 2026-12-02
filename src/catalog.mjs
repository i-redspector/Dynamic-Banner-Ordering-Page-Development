export const fileTypes = {
  pdf: { label: 'PDF', mime: 'application/pdf', signature: [37, 80, 68, 70, 45] },
  png: { label: 'PNG', mime: 'image/png', signature: [137, 80, 78, 71, 13, 10, 26, 10] },
  jpg: { label: 'JPG', mime: 'image/jpeg', signature: [255, 216, 255] },
};

export const sampleCatalog = {
  revision: 0,
  limits: { minWidth: 0.3, maxWidth: 12, minHeight: 0.3, maxHeight: 4 },
  materials: [
    { id: 'matte-vinyl', name: '13 oz Matte Vinyl', description: 'Versatile indoor and outdoor vinyl.', rate: 2400, active: true },
    { id: 'heavy-vinyl', name: '18 oz Heavy-Duty Vinyl', description: 'Thicker vinyl for demanding displays.', rate: 3200, active: true },
    { id: 'mesh-vinyl', name: 'Mesh Vinyl', description: 'Perforated material for exposed installations.', rate: 2800, active: true },
  ],
  finishing: [
    { id: 'hem', name: 'Hemmed edges', description: 'Reinforced finish around the perimeter.', rate: 600, active: true },
    { id: 'pockets', name: 'Pole pockets', description: 'Sleeves for hanging from poles.', rate: 1000, active: true },
  ],
  upload: { maxMb: 10, formats: ['pdf', 'png', 'jpg'] },
};

export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
export const areaText = (area) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(area);
export const allowedFileText = (rules) => rules.formats.map((type) => fileTypes[type].label).join(', ');
export const extension = (filename) => filename.toLowerCase().split('.').at(-1)?.replace(/^jpeg$/, 'jpg');
export const asMetres = (value) => {
  const str = String(value);
  return /^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(str) ? Number(str) : NaN;
};

function dimension(value, min, max, label) {
  const metres = asMetres(value);
  if (!Number.isFinite(metres) || metres < min || metres > max) {
    throw new ValidationError(label + ' must be between ' + min + ' and ' + max + ' m, with up to 3 decimal places.');
  }
  return metres;
}

export function quote(catalog, specs) {
  const { limits } = catalog;
  const width = dimension(specs.width, limits.minWidth, limits.maxWidth, 'Width');
  const height = dimension(specs.height, limits.minHeight, limits.maxHeight, 'Height');
  const count = Number(specs.quantity);
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new ValidationError('Quantity must be a whole number from 1 to 100.');
  const material = catalog.materials.find((item) => item.id === specs.material && item.active);
  if (!material) throw new ValidationError('Choose an available material.');
  if (!Array.isArray(specs.finishing) || new Set(specs.finishing).size !== specs.finishing.length) {
    throw new ValidationError('Choose valid finishing options.');
  }
  const selected = catalog.finishing.filter((item) => item.active && specs.finishing.includes(item.id));
  if (selected.length !== specs.finishing.length) throw new ValidationError('A finishing option is unavailable.');
  const squareMm = Math.round(width * 1000) * Math.round(height * 1000);
  const printPerBanner = Number((BigInt(squareMm) * BigInt(material.rate) + 500000n) / 1000000n);
  const finishPerBanner = selected.reduce((total, item) => total + item.rate, 0);
  return {
    width, height, quantity: count,
    area: squareMm / 1000000,
    material: { id: material.id, name: material.name, rate: material.rate },
    finishing: selected.map(({ id, name, rate }) => ({ id, name, rate })),
    print: printPerBanner * count,
    finish: finishPerBanner * count,
    total: (printPerBanner + finishPerBanner) * count,
  };
}

export async function validateFile(file, upload) {
  if (file.size < 1 || file.size > upload.maxMb * 1024 * 1024) {
    throw new ValidationError('Artwork must be between 1 byte and ' + upload.maxMb + ' MB.');
  }
  const type = extension(file.name);
  if (!upload.formats.includes(type)) throw new ValidationError('Upload a ' + allowedFileText(upload) + ' file.');
  const { signature, mime } = fileTypes[type];
  const header = new Uint8Array(await file.slice(0, signature.length).arrayBuffer());
  if (!signature.every((byte, index) => byte === header[index])) throw new ValidationError('The file contents do not match the file extension.');
  return mime;
}

function validateItems(items, type) {
  if (!Array.isArray(items) || items.length > 30) throw new ValidationError('You can configure up to 30 ' + type + ' options.');
  const ids = new Set();
  return items.map((item) => {
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,45}$/.test(item.id) || ids.has(item.id)) {
      throw new ValidationError('Each ' + type + ' option requires a unique ID.');
    }
    ids.add(item.id);
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const description = typeof item.description === 'string' ? item.description.trim() : '';
    if (!name || name.length > 70 || description.length > 140) throw new ValidationError('Check the ' + type + ' names and descriptions.');
    if (!Number.isInteger(item.rate) || item.rate < (type === 'material' ? 1 : 0) || item.rate > 1000000) {
      throw new ValidationError('Check the ' + type + ' prices.');
    }
    return { id: item.id, name, description, rate: item.rate, active: item.active === true };
  });
}

export function validateCatalog(data) {
  const limits = {};
  for (const key of Object.keys(sampleCatalog.limits)) {
    limits[key] = dimension(data?.limits?.[key], 0.001, 100, key.replace(/^(min|max)/, (part) => part === 'min' ? 'Minimum ' : 'Maximum '));
  }
  if (limits.minWidth > limits.maxWidth || limits.minHeight > limits.maxHeight) throw new ValidationError('Each minimum must be at or below its maximum.');
  const materials = validateItems(data.materials, 'material');
  if (!materials.some((item) => item.active)) throw new ValidationError('Make at least one material available.');
  const finishing = validateItems(data.finishing, 'finishing');
  const upload = data.upload;
  if (!Number.isInteger(upload?.maxMb) || upload.maxMb < 1 || upload.maxMb > 20) throw new ValidationError('Upload limit must be 1–20 MB.');
  if (!Array.isArray(upload.formats) || !upload.formats.length || !upload.formats.every((key) => Object.hasOwn(fileTypes, key))) {
    throw new ValidationError('Choose at least one supported file format.');
  }
  return { limits, materials, finishing, upload: { maxMb: upload.maxMb, formats: Array.from(new Set(upload.formats)) } };
}
