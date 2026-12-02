import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quote, sampleCatalog, validateCatalog, validateFile } from '../src/catalog.mjs';

const specs = { width: '2', height: '1', quantity: '2', material: 'matte-vinyl', finishing: ['hem'] };

test('uses square metres and applies finishing per banner', () => {
  const result = quote(sampleCatalog, specs);
  assert.equal(result.area, 2);
  assert.equal(result.print, 9600);
  assert.equal(result.finish, 1200);
  assert.equal(result.total, 10800);
});

test('rounds per banner at half a cent', () => {
  const catalog = {
    ...sampleCatalog,
    materials: [{ ...sampleCatalog.materials[0], rate: 5 }],
  };
  assert.equal(quote(catalog, { ...specs, width: '.5', height: '.6', finishing: [] }).total, 4);
});

test('rejects out-of-range dimensions and invalid options', () => {
  for (const invalid of [{ width: '.299' }, { height: '4.01' }, { width: '1.0001' }, { quantity: '1.1' }, { finishing: ['hem', 'hem'] }]) {
    assert.throws(() => quote(sampleCatalog, { ...specs, ...invalid }));
  }
});

test('supports new finishing without code and rejects inverted admin limits', () => {
  const eyelets = { id: 'eyelets', name: 'Eyelets', description: '', rate: 100, active: true };
  const catalog = validateCatalog({ ...sampleCatalog, finishing: [...sampleCatalog.finishing, eyelets] });
  assert.equal(quote(catalog, { ...specs, finishing: ['hem', 'eyelets'] }).total, 11000);
  assert.throws(() => validateCatalog({ ...sampleCatalog, limits: { ...sampleCatalog.limits, minWidth: 20 } }), /minimum/i);
});

test('checks upload extension, header and byte count', async () => {
  const rules = { formats: ['pdf'], maxMb: 1 };
  assert.equal(await validateFile(new File(['%PDF-1.7'], 'banner.PDF'), rules), 'application/pdf');
  await assert.rejects(validateFile(new File(['%PDF-1.7'], 'banner.gif'), rules), /upload a PDF/i);
  await assert.rejects(validateFile(new File(['bad data'], 'banner.pdf'), rules), /contents/i);
  await assert.rejects(validateFile(new File([new Uint8Array(1048577)], 'banner.pdf'), rules), /1 MB/i);
});
