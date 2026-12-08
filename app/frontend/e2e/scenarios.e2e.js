import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, signIn, uniqueEmail } from './helpers.js';

let ctx; let page;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

test('signs in', async () => { await signIn(page, uniqueEmail('scenarios'), 'scenario-password', { create: true }); });

test('the customer support center example loads with people, LLM agents, materials, and its one conflict', async () => {
  await page.selectOption('#example-list', 'customer-support-center.json');
  await page.waitForSelector('#project-label:has-text("Customer support center with LLM agents")');
  assert.equal(await page.locator('.workflow-node').count(), 13);
  assert.equal(await page.locator('g.edge').count(), 10);
  assert.equal(await page.locator('.workflow-node.kind-human').count(), 7);
  assert.equal(await page.locator('.workflow-node.kind-agentic').count(), 5);
  assert.match(await page.locator('#summary').textContent(), /Estimate 307,700 USD/);
  assert.match(await page.locator('#summary').textContent(), /Materials 84,800 USD/);
  assert.equal(await page.locator('g.edge.conflict').count(), 1);
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.dependencies li.conflict:has-text("Office fit-out")');
  assert.equal(await page.locator('.dependencies li.conflict').count(), 1);
});

test('the smart intersection example loads conflict-free, and reads in Spanish', async () => {
  await page.click('[data-tab=graph]');
  await page.selectOption('#example-list', 'smart-intersection.json');
  await page.waitForSelector('#project-label:has-text("Smart intersection with cameras and LLMs")');
  assert.equal(await page.locator('.workflow-node').count(), 13);
  assert.equal(await page.locator('g.edge.conflict').count(), 0);
  assert.match(await page.locator('#summary').textContent(), /Estimate 433,007.20 USD/);
  await page.selectOption('#language-select', 'es');
  await page.waitForSelector('[data-tab=timeline]:has-text("Cronograma")'); await page.waitForSelector('body:not([aria-busy])');
  assert.match(await page.locator('#summary').textContent(), /Estimación 433\.007,20 USD/);
  await page.click('.workflow-node:has-text("Camera detection")');
  await page.waitForSelector('#properties .panel-meta:has-text("Modelo de visión")');
  await page.selectOption('#language-select', 'en');
  await page.waitForSelector('[data-tab=timeline]:has-text("Timeline")'); await page.waitForSelector('body:not([aria-busy])');
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
