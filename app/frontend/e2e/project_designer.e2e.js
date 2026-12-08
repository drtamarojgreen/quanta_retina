import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, signIn, uniqueEmail } from './helpers.js';

let browser; let page; let consoleErrors;
const PROJECT = `Research platform ${Date.now()}`;

before(async () => { ({ browser, consoleErrors } = await launch().then(async ctx => { page = await ctx.newPage(); return ctx; })); });
after(async () => { await browser?.close(); });

test('a new member signs up from the designer', async () => {
  await signIn(page, uniqueEmail('planner'), 'planner-password', { create: true });
});

test('creates a project with a planned window', async () => {
  await page.fill('.inline-form input', PROJECT);
  await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("${PROJECT}")`);
  await page.fill('#properties [name=description]', 'Agentic and human build');
  await page.fill('#properties [name=plannedStartOn]', '2027-01-04');
  await page.fill('#properties [name=plannedEndOn]', '2027-03-26');
  await page.click('#properties button[type=submit]');
  await page.waitForSelector('#message:has-text("Project saved")');
});

test('adds a standard-cost Quanta component whose cost is read-only', async () => {
  await page.click('.palette-item[data-type-key=quanta_porto]');
  await page.waitForSelector('.workflow-node.type-quanta_porto');
  await page.waitForSelector('#properties .readonly-rate');
  assert.equal(await page.locator('#properties [name=rateAmount]').count(), 0);
});

test('drags a human resource onto the canvas and plans it with an editable hourly cost', async () => {
  const canvas = await page.locator('#canvas').boundingBox();
  await page.dragAndDrop('.palette-item[data-type-key=researcher]', '#canvas', { targetPosition: { x: canvas.width / 2 + 150, y: 300 } });
  await page.waitForSelector('.workflow-node.type-researcher');
  await page.click('.workflow-node.type-researcher');
  await page.fill('#properties [name=title]', 'Lead researcher'); await page.press('#properties [name=title]', 'Tab');
  await page.waitForSelector('.workflow-node.type-researcher .node-title:has-text("Lead researcher")');
  await page.fill('#properties [name=rateAmount]', '95.50');
  await page.click('#properties .cost-form button[type=submit]');
  await page.waitForSelector('#message:has-text("Cost saved")');
  await page.fill('#properties [name=effort]', '40'); await page.press('#properties [name=effort]', 'Tab');
  await page.waitForSelector('#properties .estimate strong:has-text("3,820 USD")');
  await page.fill('#properties [name=plannedStartOn]', '2027-01-25'); await page.press('#properties [name=plannedStartOn]', 'Tab');
  await page.waitForSelector('.workflow-node.type-researcher .node-dates:not(.muted)');
  await page.fill('#properties [name=plannedEndOn]', '2027-02-07'); await page.press('#properties [name=plannedEndOn]', 'Tab');
  await page.waitForSelector('.workflow-node.type-researcher .node-dates:has-text("Feb 7, 2027")');
});

test('connects elements port to port and retypes the connection', async () => {
  const from = await page.locator('.workflow-node.type-quanta_porto .port.output').boundingBox();
  const to = await page.locator('.workflow-node.type-researcher').boundingBox();
  await page.mouse.move(from.x + 7, from.y + 7); await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + 20, { steps: 8 }); await page.mouse.up();
  await page.waitForSelector('#properties h2:has-text("Connection")');
  await page.selectOption('#properties [name=connectionType]', 'orange_flow');
  await page.waitForSelector('g.edge .edge-label:has-text("Human review")');
});

test('unsaved project text survives other edits, and a rename then an immediate drag keeps both', async () => {
  await page.click('#canvas', { position: { x: 20, y: 20 } }); // deselect: project panel
  await page.fill('#properties [name=description]', 'Draft not saved yet');
  const node = await page.locator('.workflow-node.type-quanta_porto').boundingBox();
  await page.mouse.move(node.x + 60, node.y + 30); await page.mouse.down();
  await page.mouse.move(node.x + 60, node.y + 150, { steps: 6 }); await page.mouse.up();
  await page.click('#canvas', { position: { x: 20, y: 20 } });
  assert.equal(await page.inputValue('#properties [name=description]'), 'Draft not saved yet');

  await page.click('.workflow-node.type-quanta_porto');
  await page.fill('#properties [name=title]', 'Porto agent');
  const box = await page.locator('.workflow-node.type-quanta_porto').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 30); await page.mouse.down(); // blur commits the rename
  await page.mouse.move(box.x + 260, box.y + 30, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(500);
  await page.reload(); await page.waitForSelector('.session-user');
  await page.selectOption('#project-list', { label: PROJECT });
  await page.waitForSelector('.workflow-node.type-quanta_porto .node-title:has-text("Porto agent")');
  const after = await page.locator('.workflow-node.type-quanta_porto').evaluate(el => parseFloat(el.style.left));
  assert.ok(after >= 180, `moved node keeps its new position (left=${after})`);
});

test('the timeline shows the schedule and the server-computed cost projection', async () => {
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.gantt-bar.kind-human');
  await page.waitForSelector('.cost-chart .seg.kind-human');
  await page.waitForSelector('.unscheduled .chip-button:has-text("Porto agent")');
  await page.click('.cost-controls .btn.link');
  const rows = await page.locator('.cost-table tbody tr').allTextContents();
  assert.ok(rows.some(row => row.includes('1,910')), `14 days split 7/7 across Jan/Feb: ${rows.join(' | ')}`);
  await page.click('.segmented button:has-text("Week")');
  await page.waitForSelector('h3:has-text("Estimated cost by week")');
});

test('after a reload the session and the saved project are restored', async () => {
  await page.reload();
  await page.waitForSelector('.session-user');
  await page.selectOption('#project-list', { label: PROJECT });
  await page.waitForSelector('.workflow-node.type-researcher .node-title:has-text("Lead researcher")');
  await page.waitForSelector('g.edge .edge-label:has-text("Human review")');
  assert.match(await page.locator('#summary').textContent(), /3,820/);
});

test('the Delete key removes the selected connection', async () => {
  await page.click('g.edge .edge-hit', { force: true });
  await page.waitForSelector('#properties h2:has-text("Connection")');
  await page.keyboard.press('Delete');
  await page.waitForSelector('g.edge', { state: 'detached' });
});

test('no console errors were logged', () => assert.deepEqual(consoleErrors, []));
