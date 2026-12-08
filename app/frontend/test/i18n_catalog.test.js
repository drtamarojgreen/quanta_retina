import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const load = async locale => JSON.parse(await readFile(join(root, 'src/i18n/locales', `${locale}.json`), 'utf8'));
const placeholders = text => [...text.matchAll(/\{([a-zA-Z_]+)\}/g)].map(m => m[1]).sort();

async function sources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await sources(path));
    else if (entry.name.endsWith('.js')) out.push({ path, text: await readFile(path, 'utf8') });
  }
  return out;
}

test('every locale has exactly the English keys, with the same parameters and no empty text', async () => {
  const en = await load('en'); const es = await load('es');
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const key of Object.keys(en)) {
    assert.deepEqual(placeholders(es[key]), placeholders(en[key]), `parameters of ${key}`);
    assert.notEqual(es[key].trim(), '', `es ${key} is empty`);
  }
});

test('every key the code uses exists, and every key in the catalog is used', async () => {
  const en = await load('en');
  const files = await sources(join(root, 'src'));
  const used = new Set();
  for (const { text } of files) {
    for (const m of text.matchAll(/\bt\(\s*'([a-z0-9_.]+)'/g)) used.add(m[1]);
    for (const m of text.matchAll(/\btn\(\s*'([a-z0-9_.]+)'/g)) { used.add(`${m[1]}.one`); used.add(`${m[1]}.other`); }
    for (const m of text.matchAll(/data-i18n(?:-[a-z-]+)?="([a-z0-9_.]+)"/g)) used.add(m[1]);
    for (const m of text.matchAll(/\b[a-zA-Z0-9]*Key:\s*'([a-z0-9_.]+)'/g)) used.add(m[1]);
  }
  const html = await Promise.all(['index.html', 'chat.html'].map(f => readFile(join(root, 'public', f), 'utf8')));
  for (const text of html) for (const m of text.matchAll(/data-i18n(?:-[a-z-]+)?="([a-z0-9_.]+)"/g)) used.add(m[1]);
  const unknown = [...used].filter(key => !(key in en)).sort();
  const unused = Object.keys(en).filter(key => !used.has(key)).sort();
  assert.deepEqual(unknown, [], 'keys used in code but missing from en.json');
  assert.deepEqual(unused, [], 'keys in en.json that no code uses');
});
