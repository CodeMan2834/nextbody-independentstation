import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const { outputFiles } = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/lib/inquiry-options.ts', import.meta.url))],
  write: false,
  format: 'esm',
});
const { COUNTRIES, matchesCountry, BUSINESS_TYPES, INQUIRY_TYPES } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

test('inquiry dropdowns include all requested categories in order', () => {
  assert.deepEqual(INQUIRY_TYPES, [
    'Product Inquiry', 'Request a Quote', 'Book a Demo', 'Distributor Partnership',
    'Technical & Integration Inquiry', 'Other',
  ]);
  assert.deepEqual(BUSINESS_TYPES, [
    'Gym / Fitness Center', 'Personal Training Studio', 'Medical / Rehabilitation Center',
    'Beauty / Wellness Center', 'Distributor / Importer', 'Sports Science / Research Institution',
    'Orthotics / Footwear Business', 'Other',
  ]);
});

test('all 249 regions plus Other are selectable and findable by their label', () => {
  assert.equal(COUNTRIES.length, 250);
  assert.equal(new Set(COUNTRIES).size, 250);
  assert.equal(COUNTRIES.at(-1), 'Other');
  for (const name of COUNTRIES) assert.ok(matchesCountry(name, name), name);
  for (const label of ['Germany', 'Italy', 'Turkey', 'Spain', 'United Kingdom', 'United Arab Emirates',
    'Åland Islands', 'Curaçao', 'U.S. Virgin Islands']) assert.ok(COUNTRIES.includes(label), label);
});

test('country search supports common aliases, accents and punctuation, but excludes invalid entries', () => {
  const matches = query => COUNTRIES.filter(country => matchesCountry(country, query));
  for (const [query, name] of [
    [' U.K. ', 'United Kingdom'], ['UAE', 'United Arab Emirates'], ['U.A.E.', 'United Arab Emirates'],
    ['Türkiye', 'Turkey'], ['turkiYe', 'Turkey'], ['españa', 'Spain'], ['Italia', 'Italy'],
    ['deutsch', 'Germany'], ['阿联酋', 'United Arab Emirates'],
    ['Ukr', 'Ukraine'], ['Curacao', 'Curaçao'], ['not a country', null],
  ]) assert.deepEqual(matches(query), name ? [name] : [], query);
});
