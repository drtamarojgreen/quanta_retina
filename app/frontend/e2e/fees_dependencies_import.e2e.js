import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, signIn, uniqueEmail } from './helpers.js';

let ctx; let page;
const PROJECT = `Fees and timing ${Date.now()}`;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

async function addAt(typeKey, x, y) {
  const canvas = await page.locator('#canvas').boundingBox();
  const before = await page.locator(`.workflow-node.type-${typeKey}`).count();
  await page.dragAndDrop(`.palette-item[data-type-key=${typeKey}]`, '#canvas', { targetPosition: { x: Math.min(x, canvas.width - 40), y } });
  await page.waitForFunction(([key, n]) => document.querySelectorAll(`.workflow-node.type-${key}`).length > n, [typeKey, before]);
  return page.locator(`.workflow-node.type-${typeKey}`).nth(before);
}

async function plan(node, title, start, end) {
  await node.click();
  await page.fill('#properties [name=title]', title); await page.press('#properties [name=title]', 'Tab');
  await page.waitForSelector(`#properties h2:has-text("${title}")`);
  await page.fill('#properties [name=plannedStartOn]', start); await page.press('#properties [name=plannedStartOn]', 'Tab');
  await page.fill('#properties [name=plannedEndOn]', end); await page.press('#properties [name=plannedEndOn]', 'Tab');
  await page.waitForSelector(`.workflow-node:has-text("${title}") .node-dates:not(.muted)`);
}

test('sets up a project', async () => {
  await signIn(page, uniqueEmail('fees'), 'fees-password', { create: true });
  await page.fill('.inline-form input', PROJECT); await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("${PROJECT}")`);
});

test('a person can be charged a fixed fee for the project', async () => {
  const person = await addAt('clinical_advisor', 160, 140);
  await plan(person, 'Advisor', '2027-01-04', '2027-01-15');
  assert.deepEqual(await page.locator('#properties [name=rateUnit] option').allTextContents(), ['per hour', 'per project']);
  await page.fill('#properties [name=rateAmount]', '4500');
  await page.selectOption('#properties [name=rateUnit]', 'PER_PROJECT');
  await page.click('#properties .cost-form button[type=submit]');
  await page.waitForSelector('#properties .estimate strong:has-text("4,500 USD")');
  await page.waitForSelector('#properties .hint:has-text("fixed fee for the project")');
  assert.equal(await page.locator('#properties [name=effort]').count(), 0, 'effort is not billed for a project fee');
});

test('a finish-before connection flags a successor planned too early, and clears when replanned', async () => {
  const build = await addAt('ml_pipeline', 520, 140);
  await plan(build, 'Build', '2027-01-12', '2027-01-29');
  const from = await page.locator('.workflow-node:has-text("Advisor") .port.output').boundingBox();
  const to = await build.boundingBox();
  await page.mouse.move(from.x + 7, from.y + 7); await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + 20, { steps: 8 }); await page.mouse.up();
  await page.waitForSelector('#properties h2:has-text("Connection")');
  await page.check('#properties input[name=dependency][value=FINISH_TO_START]');
  await page.waitForSelector('#properties .warning:has-text("Build starts 2027-01-12 but must wait for Advisor to finish on 2027-01-15")');
  await page.waitForSelector('g.edge.conflict .edge-label:has-text("finish → start")');

  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.dependencies li.conflict:has-text("Advisor")');
  await page.waitForSelector('.gantt-bar.conflict');

  await page.click('.dependencies li.conflict button:has-text("Build")');
  await page.fill('#properties [name=plannedStartOn]', '2027-01-18'); await page.press('#properties [name=plannedStartOn]', 'Tab');
  await page.waitForSelector('g.edge.conflict', { state: 'detached' });
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.dependencies li.ok:has-text("On schedule")');
});

test('a file with any invalid part is rejected in a dialog and nothing is imported', async () => {
  const file = join(tmpdir(), `bad-import-${Date.now()}.json`);
  await writeFile(file, JSON.stringify({ project: { name: 'Should not exist' }, nodes: [
    { id: 'ok', type: 'researcher' }, { id: 'typo', type: 'researcher', plannedStartOn: '2027-02-30', plannedEndOn: '2027-03-01' }, { id: 'ghost', type: 'time_machine' }
  ], connections: [{ from: 'ok', to: 'nobody' }] }));
  await page.click('[data-tab=graph]');
  const nodesBefore = await page.locator('.workflow-node').count();
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Import JSON');
  await (await chooser).setFiles(file);
  const dialog = page.locator('#error-dialog');
  await dialog.waitFor({ state: 'visible' });
  assert.equal(await dialog.locator('h2').textContent(), 'Import cancelled');
  assert.match(await dialog.locator('.dialog-message').textContent(), /nothing was saved/);
  assert.deepEqual(await dialog.locator('.dialog-details li').allTextContents(), [
    'Element 2 (typo): planned start “2027-02-30” is not a date (use YYYY-MM-DD)',
    'Element 3 (ghost): unknown component type “time_machine”',
    'Connection 1 (ok → nobody): no element with id “nobody”'
  ]);
  await dialog.locator('button:has-text("Close")').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.workflow-node').count(), nodesBefore, 'the open project is unchanged');
  assert.equal(await page.locator('#project-list option:has-text("Should not exist")').count(), 0);
});

test('a file that is not JSON is rejected in the dialog too', async () => {
  const file = join(tmpdir(), `not-json-${Date.now()}.json`);
  await writeFile(file, 'this is not json');
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Import JSON');
  await (await chooser).setFiles(file);
  await page.locator('#error-dialog h2:has-text("This file cannot be imported")').waitFor();
  await page.keyboard.press('Escape');
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
