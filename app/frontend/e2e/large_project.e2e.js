import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, signIn, uniqueEmail } from './helpers.js';

let ctx; let page;
const N = 400;
const PROJECT = `Large ${Date.now()}`;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

test('imports a 400-element project', async () => {
  await signIn(page, uniqueEmail('large'), 'large-password', { create: true });
  const nodes = Array.from({ length: N }, (_, i) => ({ id: `n${i}`, type: 'researcher', title: `Element ${i}`, left: `${(i % 20) * 240}px`, top: `${Math.floor(i / 20) * 160}px`,
    plannedStartOn: `2027-0${1 + (i % 9)}-01`, plannedEndOn: `2027-0${1 + (i % 9)}-25`, customRate: { amount: '40', unit: 'PER_HOUR', currency: 'USD' }, estimatedQuantity: '36000', estimatedQuantityUnit: 'seconds' }));
  const connections = Array.from({ length: N - 1 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}`, type: 'data_flow', dependency: 'CONCURRENT' }));
  const file = join(tmpdir(), `large-${Date.now()}.json`);
  await writeFile(file, JSON.stringify({ project: { name: PROJECT }, nodes, connections }));
  const chooser = page.waitForEvent('filechooser');
  await page.click('text=Import JSON');
  await (await chooser).setFiles(file);
  await page.waitForSelector(`#project-label:has-text("${PROJECT}")`);
  await page.waitForFunction(n => document.querySelector('#canvas').dataset.elementCount === String(n), N);
  assert.match(await page.locator('#summary').textContent(), /Estimate 160,000 USD/);
});

test('zoomed out to fit the whole project, cards show only their titles', async () => {
  assert.equal(await page.locator('.workflow-node.compact').count(), await page.locator('.workflow-node').count());
  assert.match(await page.locator('.canvas-status').textContent(), new RegExp(`^Showing \\d+ of ${N} elements`));
});

test('zoomed in, only the cards and connections in view are in the page, and panning draws the rest', async () => {
  for (let i = 0; i < 6; i += 1) await page.click('#zoom-in');
  // Six zoom steps from the fitted 0.3, each drawn on its own frame: wait for the last one.
  await page.waitForFunction(() => document.querySelector('.world').style.transform.includes('scale(0.89') && document.querySelector('.workflow-node') && !document.querySelector('.workflow-node.compact'));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const { drawn, status } = await page.evaluate(() => ({ drawn: document.querySelectorAll('.workflow-node').length, status: document.querySelector('.canvas-status').textContent }));
  assert.ok(drawn < N / 2, `${drawn} of ${N} cards drawn`);
  assert.equal(status, `Showing ${drawn} of ${N} elements: the ones in view`);
  assert.ok(await page.locator('g.edge').count() < N / 2);
  const before = await page.locator('.workflow-node').evaluateAll(cards => cards.map(card => card.dataset.nodeId));
  // Start the drag on empty canvas between cards, so it pans rather than moving a card.
  const start = await page.evaluate(() => {
    const rect = document.querySelector('#canvas').getBoundingClientRect();
    for (let y = rect.bottom - 20; y > rect.top + 100; y -= 7) {
      for (let x = rect.right - 20; x > rect.left + 100; x -= 7) {
        if (document.elementFromPoint(x, y)?.matches('#canvas, .world, .edge-layer')) return { x, y };
      }
    }
    throw new Error('no empty canvas to start a pan from');
  });
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(start.x - 600, start.y - 400, { steps: 6 }); await page.mouse.up();
  await page.waitForFunction(ids => [...document.querySelectorAll('.workflow-node')].some(card => !ids.includes(card.dataset.nodeId)), before);
});

test('an element chosen in the timeline is drawn and selected even if it was out of view', async () => {
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.gantt-scroll');
  assert.equal(await page.locator('.gantt').getAttribute('aria-rowcount'), String(N + 1));
  const rows = await page.locator('.gantt-row.virtual').count();
  assert.ok(rows > 0 && rows < N, `${rows} of ${N} rows drawn`);
  await page.locator('.gantt-scroll').evaluate(scroller => { scroller.scrollTop = scroller.scrollHeight; });
  await page.waitForSelector(`.gantt-row.virtual[aria-rowindex="${N + 1}"]`);
  const last = page.locator(`.gantt-row.virtual[aria-rowindex="${N + 1}"] .gantt-label`);
  const title = await last.locator('.gantt-title').textContent();
  await last.click();
  await page.waitForSelector(`#properties h2:text-is("${title}")`);
  await page.waitForSelector(`.workflow-node.selected:has-text("${title}")`);
});

test('the Gantt keeps its scroll position when the timeline re-renders', async () => {
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.gantt-scroll');
  await page.locator('.gantt-scroll').evaluate(scroller => { scroller.scrollTop = 6000; });
  await page.waitForSelector('.gantt-row.virtual[aria-rowindex="170"]');
  await page.click('.segmented button:has-text("Week")'); // refetches the schedule and re-renders
  await page.waitForSelector('.segmented button[aria-pressed=true]:has-text("Week")');
  await page.waitForSelector('.gantt-row.virtual[aria-rowindex="170"]');
  assert.equal(await page.locator('.gantt-scroll').evaluate(scroller => scroller.scrollTop), 6000);
  await page.click('.segmented button:has-text("Month")');
});

test('a project opened while the timeline is showing is fitted when the graph is shown', async () => {
  await page.fill('.inline-form input', `${PROJECT} other`); await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("${PROJECT} other")`);
  await page.click('[data-tab=timeline]');
  await page.selectOption('#project-list', { label: PROJECT }); // reopened while the timeline is showing
  await page.waitForSelector('.gantt-scroll');
  await page.click('[data-tab=graph]');
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#canvas').getBoundingClientRect();
    return [...document.querySelectorAll('.workflow-node')].some(card => {
      const box = card.getBoundingClientRect();
      return box.left >= canvas.left && box.right <= canvas.right && box.top >= canvas.top && box.bottom <= canvas.bottom;
    });
  });
  const opened = await page.locator('.world').evaluate(world => world.style.transform);
  await page.click('#zoom-fit');
  assert.equal(opened, await page.locator('.world').evaluate(world => world.style.transform), 'the same view the Fit button gives');
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
