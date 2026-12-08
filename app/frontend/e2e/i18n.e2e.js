import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_URL, CHAT_CODE, launch, uniqueEmail } from './helpers.js';

let ctx; let page;
const PROJECT = `Proyecto ${Date.now()}`;

before(async () => { ctx = await launch(); page = await ctx.newPage(); });
after(async () => { await ctx?.browser.close(); });

// Every piece of interface chrome must have gone through the translator. User and server
// data (project names, element titles, catalog labels) is marked data-content and skipped.
async function untranslatedChrome() {
  return page.evaluate(() => {
    const pseudo = text => text.includes('⟦') || text.trim() === '' || !/[A-Za-z]/.test(text);
    const out = [];
    const chrome = 'button, label, legend, h1, h2, h3, th, summary, option, .hint, .muted, nav a, .status-line, .empty-plan';
    for (const el of document.querySelectorAll(chrome)) {
      if (el.closest('[data-content]') || el.closest('[hidden]') || el.closest('dialog:not([open])')) continue;
      const own = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('');
      if (!pseudo(own)) out.push(`${el.tagName.toLowerCase()}: ${own.trim()}`);
    }
    for (const el of document.querySelectorAll('[placeholder], [aria-label], [title]')) {
      if (el.closest('[data-content]')) continue;
      for (const attr of ['placeholder', 'aria-label', 'title']) {
        const value = el.getAttribute(attr);
        if (value && !pseudo(value)) out.push(`${attr}: ${value}`);
      }
    }
    return [...new Set(out)];
  });
}

test('the designer opens in Spanish for a Spanish-speaking browser', async () => {
  const spanish = await ctx.browser.newPage({ locale: 'es-MX' });
  await spanish.goto(`${BASE_URL}/`);
  await spanish.waitForSelector('#login-form');
  assert.equal(await spanish.locator('html').getAttribute('lang'), 'es');
  assert.equal(await spanish.locator('h1').textContent(), 'Diseñador de proyectos QuantaGraph');
  assert.equal(await spanish.locator('#login-form button[value=login]').textContent(), 'Iniciar sesión');
  await spanish.close();
});

test('the language can be switched, and the choice is remembered', async () => {
  await page.goto(`${BASE_URL}/?lang=es`);
  await page.fill('#login-form [name=email]', uniqueEmail('idioma'));
  await page.fill('#login-form [name=password]', 'idioma-password');
  await page.click('#login-form button[value=signup]');
  await page.waitForSelector('.session-user');
  await page.waitForSelector('.palette-item');
  assert.equal(await page.locator('[data-tab=timeline]').textContent(), 'Cronograma');
  assert.equal(await page.locator('.palette-item[data-type-key=researcher] .palette-label').textContent(), 'Investigador', 'catalog labels come from the server in Spanish');
  await page.selectOption('#language-select', 'en');
  await page.waitForSelector('[data-tab=timeline]:has-text("Timeline")'); await page.waitForSelector('body:not([aria-busy])');
  assert.equal(await page.locator('.palette-item[data-type-key=researcher] .palette-label').textContent(), 'Researcher');
  await page.selectOption('#language-select', 'es');
  await page.waitForSelector('[data-tab=timeline]:has-text("Cronograma")'); await page.waitForSelector('body:not([aria-busy])');
  await page.reload();
  await page.waitForSelector('.palette-item');
  assert.equal(await page.locator('#language-select').inputValue(), 'es');
});

test('amounts, dates, and server messages follow the locale', async () => {
  await page.fill('.inline-form input', PROJECT); await page.click('.inline-form button');
  await page.waitForSelector(`#project-label:has-text("${PROJECT}")`);
  await page.click('.palette-item[data-type-key=researcher]');
  await page.waitForSelector('#properties [name=rateAmount]');
  await page.fill('#properties [name=rateAmount]', '95.50');
  await page.click('#properties .cost-form button[type=submit]');
  await page.waitForSelector('#message:has-text("Coste guardado")');
  await page.fill('#properties [name=effort]', '40'); await page.press('#properties [name=effort]', 'Tab');
  await page.waitForSelector('#properties .estimate strong:has-text("3820 USD")');
  await page.fill('#properties [name=plannedStartOn]', '2027-01-25'); await page.press('#properties [name=plannedStartOn]', 'Tab');
  await page.fill('#properties [name=plannedEndOn]', '2027-02-07'); await page.press('#properties [name=plannedEndOn]', 'Tab');
  await page.waitForSelector('.workflow-node .node-dates:has-text("25 ene – 7 feb 2027")');
  await page.click('[data-tab=timeline]');
  await page.waitForSelector('.tick-label:has-text("feb")');
  await page.waitForSelector('h3:has-text("Coste estimado por mes (USD)")');

  const file = join(tmpdir(), `importacion-${Date.now()}.json`);
  await writeFile(file, JSON.stringify({ project: { name: 'x' }, nodes: [{ id: 'g', type: 'time_machine' }], connections: [] }));
  const chooser = page.waitForEvent('filechooser');
  await page.click('button:has-text("Importar JSON")');
  await (await chooser).setFiles(file);
  await page.locator('#error-dialog h2:has-text("Importación cancelada")').waitFor();
  assert.deepEqual(await page.locator('#error-dialog .dialog-details li').allTextContents(), ['Elemento 1 (g): tipo de componente desconocido “time_machine”']);
  await page.click('#error-dialog button');
});

test('pseudo-localization finds no untranslated interface text', async () => {
  await page.goto(`${BASE_URL}/?lang=qps`);
  await page.waitForSelector('.palette-item');
  await page.selectOption('#project-list', { label: PROJECT });
  await page.waitForSelector('.workflow-node');
  const graphProject = await untranslatedChrome();
  await page.click('.workflow-node');
  await page.waitForSelector('#properties .materials');
  const graphElement = await untranslatedChrome();
  await page.click('[data-tab=timeline]');
  await page.click('.cost-controls .btn.link');
  const timeline = await untranslatedChrome();
  assert.deepEqual([...new Set([...graphProject, ...graphElement, ...timeline])], []);
});

test('the team chat is translated too', async () => {
  const chat = await ctx.browser.newPage();
  await chat.goto(`${BASE_URL}/chat?lang=es`);
  await chat.waitForSelector('#userCode');
  assert.equal(await chat.locator('label[for=userCode]').textContent(), 'Introduce tu código de usuario');
  await chat.fill('#userCode', 'TJG-0000-0000'); await chat.click('button[type=submit]');
  await chat.waitForSelector('.form-error:has-text("Código de usuario no válido")');
  await chat.fill('#userCode', CHAT_CODE); await chat.click('button[type=submit]');
  await chat.waitForSelector('.sidebar-title:has-text("Salas")');
  assert.equal(await chat.locator('.composer-send').textContent(), 'Enviar');
  await chat.close();
});

test('no console errors were logged', () => assert.deepEqual(ctx.consoleErrors, []));
