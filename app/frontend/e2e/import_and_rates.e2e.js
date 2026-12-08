import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ADMIN, launch, signIn, uniqueEmail } from './helpers.js';

const fixture = fileURLToPath(new URL('./fixtures/demo-workflow.json', import.meta.url));
let ctx; let member; let admin;
const cents = 1 + (Date.now() % 9); // a fresh standard amount each run: 0.00N USD per token

before(async () => { ctx = await launch(); member = await ctx.newPage(); admin = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

test('a member imports the static demo workflow', async () => {
  await signIn(member, uniqueEmail('importer'), 'importer-password', { create: true });
  const chooser = member.waitForEvent('filechooser');
  await member.click('text=Import JSON');
  await (await chooser).setFiles(fixture);
  await member.waitForSelector('#message:has-text("Imported 29 element(s) and 16 connection(s)")', { timeout: 60_000 });
  assert.equal(await member.locator('.workflow-node').count(), 29);
  assert.equal(await member.locator('g.edge').count(), 16);
});

test('zoom controls change the view', async () => {
  const before = await member.locator('.world').getAttribute('style');
  await member.click('#zoom-in');
  assert.notEqual(await member.locator('.world').getAttribute('style'), before);
  await member.click('#zoom-fit');
});

test('an administrator publishes a standard cost version', async () => {
  await signIn(admin, ADMIN.email, ADMIN.password);
  await admin.click('.admin-panel summary');
  await admin.selectOption('.admin-panel [name=type]', 'quanta_memora');
  await admin.fill('.admin-panel [name=amount]', `0.00${cents}`);
  await admin.selectOption('.admin-panel [name=unit]', 'PER_TOKEN');
  const soon = new Date(Date.now() + 2000); soon.setMinutes(soon.getMinutes() - soon.getTimezoneOffset());
  await admin.fill('.admin-panel [name=effectiveAt]', soon.toISOString().slice(0, 19));
  await admin.click('.admin-panel button[type=submit]');
  await admin.waitForSelector('#message:has-text("Published standard rate version")');
});

test('the member explicitly moves an element to the new standard cost and estimates tokens', async () => {
  await member.click('.workflow-node.type-quanta_memora');
  await member.waitForSelector('#properties .readonly-rate');
  await member.waitForTimeout(2500); // let the new version's effective time pass
  await member.click('#properties button:has-text("Use latest standard cost")');
  await member.waitForSelector(`#properties .readonly-rate:has-text("0.00${cents} USD per token")`);
  await member.fill('#properties [name=effort]', '500000'); await member.press('#properties [name=effort]', 'Tab');
  await member.waitForSelector(`#properties .estimate strong:has-text("${(500 * cents).toLocaleString('en-US')} USD")`);
});

test('export produces demo-compatible JSON including the plan', async () => {
  const download = member.waitForEvent('download');
  await member.click('text=Export JSON');
  const json = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.equal(json.nodes.length, 29);
  assert.equal(json.connections.length, 16);
  assert.ok(json.nodes.some(node => node.type === 'quanta_memora' && node.estimatedQuantity === '500000.0'));
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
