import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, signIn, uniqueEmail } from './helpers.js';

let ctx; let page;
const PROJECT = `Materials ${Date.now()}`;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

async function addMaterial(title, quantity, unitCost, description = '') {
  await page.fill('#properties [name=materialTitle]', title);
  if (description) await page.fill('#properties [name=materialDescription]', description);
  await page.fill('#properties [name=materialQuantity]', quantity);
  await page.fill('#properties [name=materialUnitCost]', unitCost);
  await page.click('#properties .material-form button:has-text("Add material")');
  await page.waitForSelector(`#properties .material:has-text("${title}")`);
}

test('sets up a planned project with an agentic element', async () => {
  await signIn(page, uniqueEmail('materials'), 'materials-password', { create: true });
  await page.fill('.inline-form input', PROJECT); await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("${PROJECT}")`);
  await page.click('.palette-item[data-type-key=ml_pipeline]');
  await page.waitForSelector('#properties h2:has-text("ML Pipeline")');
  await page.fill('#properties [name=plannedStartOn]', '2027-01-22'); await page.press('#properties [name=plannedStartOn]', 'Tab');
  await page.fill('#properties [name=plannedEndOn]', '2027-02-21'); await page.press('#properties [name=plannedEndOn]', 'Tab');
  await page.waitForSelector('.workflow-node .node-dates:has-text("Feb 21, 2027")');
});

test('adds materials with a title, description, quantity, and unit cost', async () => {
  await addMaterial('EEG headset', '4', '350', 'Research-grade, 32 channels');
  await addMaterial('Analysis licence', '1', '99.5');
  const rows = await page.locator('#properties .material .material-cost').allTextContents();
  assert.deepEqual(rows, ['4 × 350 USD = 1,400 USD', '1 × 99.50 USD = 99.50 USD']);
  await page.waitForSelector('#properties .material:has-text("Research-grade, 32 channels")');
  await page.waitForSelector('#properties .materials .estimate strong:has-text("1,499.50 USD")');
  await page.waitForSelector('.workflow-node .node-materials:has-text("2 materials · 1,499.50 USD")');
  await page.waitForSelector('#summary:has-text("Materials 1,499.50 USD")');
});

test('edits and removes a material', async () => {
  await page.click('#properties .material:has-text("EEG headset") button:has-text("Edit")');
  await page.fill('#properties [name=materialQuantityEdit]', '2');
  await page.click('#properties button:has-text("Save material")');
  await page.waitForSelector('#properties .material-cost:has-text("2 × 350 USD = 700 USD")');
  page.once('dialog', dialog => dialog.accept());
  await page.click('#properties .material:has-text("Analysis licence") button:has-text("Remove")');
  await page.waitForSelector('#properties .material:has-text("Analysis licence")', { state: 'detached' });
  await page.waitForSelector('#summary:has-text("Materials 700 USD")');
});

test('the timeline spreads material cost over the planned dates', async () => {
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.legend li:has-text("Materials")');
  await page.waitForSelector('.cost-chart .seg.kind-material');
  await page.click('.cost-controls .btn.link');
  const january = await page.locator('.cost-table tbody tr').first().locator('td').allTextContents();
  // 10 of the 31 planned days are in January: 700 × 10/31.
  assert.equal(january[2], '225.81');
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
