import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, signIn, uniqueEmail } from './helpers.js';

let ctx; let page;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

const summary = () => page.locator('#summary').textContent();

test('signs in and opens the project costed in four currencies', async () => {
  await signIn(page, uniqueEmail('currencies'), 'currencies-password', { create: true });
  await page.selectOption('#example-list', 'international-service-hubs.json');
  await page.waitForSelector('#project-label:has-text("Multilingual service hubs in three countries")');
  assert.equal(await page.locator('.workflow-node').count(), 12);
});

test('each currency keeps its own total and smallest unit, with one converted total in the project currency', async () => {
  assert.match(await summary(), /Estimate 120,900 EUR · 15,960,000 JPY · 1,564,000 MXN · 83,400 USD/);
  assert.equal(await page.locator('#summary .converted').textContent(), '≈ 411,616 USD in all');
  assert.equal(await page.locator('.workflow-node:has-text("Tokyo office fit-out") .node-cost').textContent(), '3,120,000 JPY');
  assert.deepEqual(await page.locator('#properties .rate-row').evaluateAll(rows => rows.map(row => [row.querySelector('span').textContent, row.querySelector('input').value])),
    [['1 EUR =', '1.08'], ['1 JPY =', '0.0067'], ['1 MXN =', '0.058']]);
});

test('the timeline charts the whole project in USD once every currency has a rate', async () => {
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.cost-projection .hint:has-text("Costs in EUR, JPY, MXN are converted to USD")');
  assert.equal(await page.locator('.cost-chart .column').count(), 6, 'May to October');
  await page.click('[data-tab=graph]');
});

test('without a rate for one currency there is no single total, and the page says which rate is missing', async () => {
  await page.fill('#properties [name=exchangeRate-MXN]', ''); await page.press('#properties [name=exchangeRate-MXN]', 'Tab');
  await page.waitForSelector('#summary .warning:has-text("Add exchange rates for MXN to see one total in USD")');
  assert.equal(await page.locator('#summary .converted').count(), 0);
  await page.waitForSelector('#properties .rate-row.missing:has-text("rate needed")');
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.cost-projection .hint:has-text("Costs in EUR, JPY, MXN are listed in the table only")');
  await page.click('[data-tab=graph]');
  await page.fill('#properties [name=exchangeRate-MXN]', '0.058'); await page.press('#properties [name=exchangeRate-MXN]', 'Tab');
  await page.waitForSelector('#summary .converted:has-text("411,616 USD")');
});

test('a code that is not an ISO 4217 currency is refused before anything is sent', async () => {
  await page.fill('#properties [name=projectCurrency]', 'ABC');
  await page.click('#properties .panel-form button[type=submit]');
  await page.waitForSelector('#message:has-text("“ABC” is not an ISO 4217 currency code.")');
  assert.equal(await page.locator('datalist#currency-codes option').count(), 156);
});

test('changing the project currency re-expresses the rates and the total', async () => {
  await page.fill('#properties [name=projectCurrency]', 'EUR');
  await page.click('#properties .panel-form button[type=submit]');
  await page.waitForSelector('#summary .converted:has-text("EUR in all")');
  assert.equal(await page.locator('#summary .converted').textContent(), '≈ 381,125.93 EUR in all');
  assert.deepEqual(await page.locator('#properties .rate-row').evaluateAll(rows => rows.map(row => [row.querySelector('span').textContent, row.querySelector('input').value])),
    [['1 JPY =', '0.006203703704'], ['1 MXN =', '0.053703703704'], ['1 USD =', '0.925925925926']]);
});

test('amounts follow the language as well as the currency', async () => {
  await page.selectOption('#language-select', 'es');
  await page.waitForSelector('[data-tab=timeline]:has-text("Cronograma")'); await page.waitForSelector('body:not([aria-busy])');
  assert.equal(await page.locator('#summary .converted').textContent(), '≈ 381.125,93 EUR en total');
  assert.equal(await page.locator('.workflow-node:has-text("Tokyo office fit-out") .node-cost').textContent(), '3.120.000 JPY');
  await page.selectOption('#language-select', 'en');
  await page.waitForSelector('[data-tab=timeline]:has-text("Timeline")'); await page.waitForSelector('body:not([aria-busy])');
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
