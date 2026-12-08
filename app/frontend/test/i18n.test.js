import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createI18n, negotiateLocale, pseudoLocalize, PSEUDO_LOCALE, SUPPORTED_LOCALES } from '../src/i18n/i18n.js';

const catalogs = {
  en: { 'greeting': 'Hello, {name}!', 'items.one': '{count} item', 'items.other': '{count} items', 'only.en': 'English only' },
  es: { 'greeting': '¡Hola, {name}!', 'items.one': '{count} elemento', 'items.other': '{count} elementos' }
};

function make(locale) {
  const missing = [];
  return { i18n: createI18n({ catalogs, locale, onMissing: (key, loc) => missing.push(`${loc}:${key}`) }), missing };
}

test('supports English and Spanish, with English as the default', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['en', 'es']);
  assert.equal(make(undefined).i18n.locale, 'en');
});

test('translates with named parameters', () => {
  assert.equal(make('en').i18n.t('greeting', { name: 'Ada' }), 'Hello, Ada!');
  assert.equal(make('es').i18n.t('greeting', { name: 'Ada' }), '¡Hola, Ada!');
});

test('falls back to English for a missing translation, and reports it', () => {
  const { i18n, missing } = make('es');
  assert.equal(i18n.t('only.en'), 'English only');
  assert.deepEqual(missing, ['es:only.en']);
});

test('an unknown key is shown as the key and reported, never as an empty string', () => {
  const { i18n, missing } = make('en');
  assert.equal(i18n.t('no.such.key'), 'no.such.key');
  assert.deepEqual(missing, ['en:no.such.key']);
});

test('chooses plural forms by each language\'s rules', () => {
  const en = make('en').i18n; const es = make('es').i18n;
  assert.equal(en.tn('items', 1), '1 item');
  assert.equal(en.tn('items', 2), '2 items');
  assert.equal(es.tn('items', 1), '1 elemento');
  assert.equal(es.tn('items', 0), '0 elementos');
  // Spanish has a "many" category for millions; without a "many" form it uses "other".
  assert.equal(es.tn('items', 1_000_000), '1.000.000 elementos');
});

test('negotiates the best supported locale from the browser\'s preferences', () => {
  assert.equal(negotiateLocale(['es-MX', 'en-US']), 'es');
  assert.equal(negotiateLocale(['fr-FR', 'de']), 'en');
  assert.equal(negotiateLocale(['EN-gb']), 'en');
  assert.equal(negotiateLocale([]), 'en');
});

test('formats numbers, money, and dates for the locale', () => {
  const en = make('en').i18n; const es = make('es').i18n;
  assert.equal(en.formatMoney(1400.5, 'USD'), '1,400.50 USD');
  assert.equal(es.formatMoney(1400.5, 'USD'), '1400,50 USD');
  assert.equal(es.formatMoney(12345.5, 'EUR'), '12.345,50 EUR');
  assert.equal(en.formatMoney(3820, 'USD'), '3,820 USD');
  assert.equal(es.formatMoney(0.5), '0,50');
  assert.equal(en.formatDate('2027-01-07'), 'Jan 7, 2027');
  assert.equal(es.formatDate('2027-01-07'), '7 ene 2027');
  assert.equal(es.formatDate('2027-01-07', { year: false }), '7 ene');
  assert.equal(es.formatMonth('2027-02-01'), 'feb');
});

test('the pseudo-locale marks every translated string and keeps parameters intact', () => {
  const pseudo = pseudoLocalize('Save {count} items');
  assert.match(pseudo, /^⟦.*⟧$/);
  assert.ok(pseudo.includes('{count}'), 'placeholders survive');
  assert.notEqual(pseudo, '⟦Save {count} items⟧', 'letters are accented');
  const { i18n } = make(PSEUDO_LOCALE);
  assert.equal(i18n.t('greeting', { name: 'Ada' }), pseudoLocalize('Hello, {name}!').replace('{name}', 'Ada'));
});

test('the pseudo-locale brackets formatted dates, so hand-built dates stand out', () => {
  const pseudo = make(PSEUDO_LOCALE).i18n;
  assert.equal(pseudo.formatDate('2027-01-25'), '⟦Jan 25, 2027⟧');
  assert.equal(pseudo.formatMonth('2027-02-01'), '⟦Feb⟧');
  assert.equal(make("en").i18n.formatDate('2027-01-25'), 'Jan 25, 2027');
});

test('money shows each currency to its own smallest unit', () => {
  const en = make('en').i18n; const es = make('es').i18n;
  assert.equal(en.formatMoney(1234.5, 'JPY'), '1,235 JPY', 'yen have no minor unit');
  assert.equal(en.formatMoney(12.5, 'KRW'), '13 KRW');
  assert.equal(en.formatMoney(12.3456, 'KWD'), '12.346 KWD', 'dinars have three');
  assert.equal(es.formatMoney(1500.125, 'BHD'), '1500,125 BHD');
  assert.equal(en.formatMoney(1500, 'KWD'), '1,500 KWD', 'whole amounts of 100 or more still drop the decimals');
  assert.equal(en.formatMoney(99.5, 'EUR'), '99.50 EUR');
  assert.equal(en.formatMoney(7, 'XYZ'), '7.00 XYZ', 'an unknown code falls back to two digits');
});

test('relative times use the largest unit that fits, in the current language', () => {
  const en = make('en').i18n; const es = make('es').i18n;
  const now = Date.parse('2027-03-10T12:00:00Z');
  assert.equal(en.formatRelativeTime('2027-03-10T11:58:00Z', now), '2 minutes ago');
  assert.equal(en.formatRelativeTime('2027-03-09T12:00:00Z', now), 'yesterday');
  assert.equal(es.formatRelativeTime('2027-03-10T09:00:00Z', now), 'hace 3 horas');
  assert.equal(en.formatRelativeTime('2027-03-10T11:59:58Z', now), '2 seconds ago');
  assert.equal(make(PSEUDO_LOCALE).i18n.formatRelativeTime('2027-03-10T11:58:00Z', now), '⟦2 minutes ago⟧');
});
