// Measures how the designer copes as projects grow: import, first render, selecting an
// element, editing a field, and the timeline. Needs the backend and frontend servers running
// (like the e2e suite). Sizes are element counts; the import limit is 1000.
//
//   node bench/designer.bench.js            # 50, 250, 1000
//   SIZES=100,500 node bench/designer.bench.js
//
// Prints a table and writes bench/designer-results.json.
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, signIn, uniqueEmail } from '../e2e/helpers.js';

const SIZES = (process.env.SIZES || '50,250,1000').split(',').map(Number);
const TYPES = ['researcher', 'software_developer', 'customer_service_agent', 'llm_agent', 'ml_pipeline', 'vision_model', 'quanta_porto'];
const HUMAN = new Set(['researcher', 'software_developer', 'customer_service_agent']);

// The same shape as the backend benchmark (lib/tasks/scale.rake), seeded so runs are comparable.
function projectFile(n) {
  let seed = n;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const day = offset => new Date(Date.UTC(2027, 0, 1 + offset)).toISOString().slice(0, 10);
  const nodes = Array.from({ length: n }, (_, i) => {
    const type = TYPES[i % TYPES.length];
    const start = Math.floor(random() * 300);
    const node = { id: `n${i}`, type, title: `Element ${i}`, left: `${(i % 40) * 220}px`, top: `${Math.floor(i / 40) * 140}px`,
      plannedStartOn: day(start), plannedEndOn: day(start + 5 + Math.floor(random() * 40)) };
    if (!type.startsWith('quanta_')) {
      node.customRate = HUMAN.has(type) ? { amount: '50', unit: 'PER_HOUR', currency: 'USD' } : { amount: '0.5', unit: 'PER_USE', currency: 'USD' };
      node.estimatedQuantity = HUMAN.has(type) ? String(3600 * 40) : '100';
      node.estimatedQuantityUnit = HUMAN.has(type) ? 'seconds' : 'uses';
    }
    if (i % 3 === 0) node.materials = [{ title: `Item ${i}`, unitCost: '120', quantity: '3' }];
    return node;
  });
  const connections = [];
  for (let i = 1; i < n; i += 1) {
    const sources = new Set([Math.floor(random() * i)]);
    if (random() < 0.5) sources.add(Math.floor(random() * i));
    for (const s of sources) connections.push({ from: `n${s}`, to: `n${i}`, type: 'data_flow', dependency: random() < 0.25 ? 'finish_to_start' : 'concurrent' });
  }
  return { project: { name: `Bench ${n}`, currency: 'USD', plannedStartOn: '2027-01-01', plannedEndOn: '2027-12-31' }, nodes, connections };
}

const time = async action => { const t0 = performance.now(); await action(); return Math.round(performance.now() - t0); };

const ctx = await launch();
const page = await ctx.newPage();
await signIn(page, uniqueEmail('bench'), 'bench-password', { create: true });
const rows = [];
for (const n of SIZES) {
  const file = join(tmpdir(), `designer-bench-${n}-${Date.now()}.json`);
  const data = projectFile(n);
  await writeFile(file, JSON.stringify(data));
  // Import adds to the open project, so each size gets a fresh, empty one.
  await page.click('[data-tab=graph]');
  await page.fill('.inline-form input', `Bench ${n}`); await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("Bench ${n}")`);
  const importMs = await time(async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.click('text=Import JSON');
    await (await chooser).setFiles(file);
    // Large projects draw only the cards in view, so wait for the canvas to report them all.
    await page.waitForFunction(count => document.querySelector('#canvas')?.dataset.elementCount === String(count) && document.querySelector('.workflow-node'), n, { timeout: 120_000 });
  });
  const domNodes = await page.evaluate(() => document.querySelectorAll('*').length);
  const cardsDrawn = await page.locator('.workflow-node').count();
  // Pan across the canvas: whatever comes into view is drawn on the next frame.
  // The drag starts on empty canvas: starting on a card would move it (a save and a totals
  // refresh) instead of panning, and slow down whatever is measured next.
  const start = await page.evaluate(() => {
    const rect = document.querySelector('#canvas').getBoundingClientRect();
    for (let y = rect.bottom - 20; y > rect.top + 100; y -= 5) {
      for (let x = rect.right - 20; x > rect.left + 100; x -= 5) if (document.elementFromPoint(x, y)?.matches('#canvas, .world, .edge-layer')) return { x, y };
    }
    throw new Error('no empty canvas to start a pan from');
  });
  const panMs = await time(async () => {
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(start.x - 600, start.y - 400, { steps: 10 }); await page.mouse.up();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  });
  // The last element sits far down the canvas; select it by keyboard, as a user tabbing would.
  // A card in view, selected by keyboard as a user tabbing to it would.
  const target = page.locator('.workflow-node').nth(Math.floor((await page.locator('.workflow-node').count()) / 2));
  const title = await target.locator('.node-title').textContent();
  const selectMs = await time(async () => { await target.focus(); await page.keyboard.press('Enter'); await page.waitForSelector(`#properties h2:text-is("${title}")`); });
  const editMs = await time(async () => {
    await page.fill('#properties [name=title]', `Renamed ${n}`); await page.press('#properties [name=title]', 'Tab');
    await page.waitForSelector(`.workflow-node:has-text("Renamed ${n}")`);
  });
  const timelineMs = await time(async () => {
    await page.click('[data-tab=timeline]');
    await page.waitForSelector('.cost-chart .column'); // the schedule is fetched when the timeline opens
    await page.evaluate(() => new Promise(requestAnimationFrame));
  });
  const timelineDom = await page.evaluate(() => document.querySelector('#timeline-pane').querySelectorAll('*').length);
  const scrollMs = await time(() => page.evaluate(() => new Promise(resolve => {
    const scroller = document.querySelector('.gantt-scroll') ?? document.scrollingElement;
    scroller.scrollTop = scroller.scrollHeight;
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  })));
  await page.click('[data-tab=graph]');
  rows.push({ elements: n, connections: data.connections.length, import_and_render_ms: importMs, dom_nodes: domNodes, cards_drawn: cardsDrawn, pan_ms: panMs,
    select_ms: selectMs, edit_title_ms: editMs, timeline_ms: timelineMs, timeline_dom_nodes: timelineDom, timeline_scroll_ms: scrollMs });
}
await ctx.browser.close();
console.table(rows);
if (ctx.consoleErrors.length) console.log('console errors:', ctx.consoleErrors);
await writeFile(new URL('./designer-results.json', import.meta.url), `${JSON.stringify(rows, null, 2)}\n`);
