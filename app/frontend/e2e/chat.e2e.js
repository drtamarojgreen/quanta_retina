import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_URL, CHAT_CODE, launch } from './helpers.js';

let ctx; let page;
const text = `e2e hello ${Date.now()}`;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

test('the seeded chat user logs in and lands in the first room', async () => {
  await page.goto(`${BASE_URL}/chat`);
  await page.fill('#userCode', CHAT_CODE);
  await page.click('text=Login');
  await page.waitForSelector('.room-button.active:has-text("General")');
});

test('posts, edits, searches, and deletes a message', async () => {
  await page.fill('.composer-input', text); await page.click('.composer-send');
  await page.waitForSelector(`.message-row.own >> text=${text}`);
  await page.click(`.message-row.own:has-text("${text}") >> text=Edit`);
  await page.fill('.composer-input', `${text} (edited)`); await page.click('text=Update');
  await page.waitForSelector(`text=${text} (edited)`);
  await page.fill('.search-input', '(EDITED)');
  await page.waitForFunction(() => document.querySelectorAll('.message-row').length >= 1 && [...document.querySelectorAll('.bubble-text')].every(el => /\(edited\)/i.test(el.textContent)));
  await page.fill('.search-input', '');
  page.once('dialog', dialog => dialog.accept());
  await page.click(`.message-row.own:has-text("${text} (edited)") >> text=Delete`);
  await page.waitForSelector(`text=${text} (edited)`, { state: 'detached' });
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
