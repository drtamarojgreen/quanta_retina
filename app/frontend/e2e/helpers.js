// Shared setup for the browser end-to-end suite. Requires the Rails backend and the
// frontend server to be running (see README). Configure with:
//   E2E_BASE_URL (default http://127.0.0.1:4173)
//   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (the admin seeded with ADMIN_EMAIL/ADMIN_PASSWORD)
//   E2E_CHAT_CODE (default TJG-8F42-A91C, the seeded demo chat user)
import { chromium } from 'playwright';

export const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:4173';
export const ADMIN = { email: process.env.E2E_ADMIN_EMAIL || 'admin@example.test', password: process.env.E2E_ADMIN_PASSWORD || 'admin-password' };
export const CHAT_CODE = process.env.E2E_CHAT_CODE || 'TJG-8F42-A91C';

export async function launch() {
  const browser = await chromium.launch();
  const consoleErrors = [];
  const newPage = async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', error => consoleErrors.push(String(error)));
    page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    return page;
  };
  return { browser, newPage, consoleErrors };
}

export const uniqueEmail = prefix => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;

export async function signIn(page, email, password, { create = false } = {}) {
  await page.goto(`${BASE_URL}/`);
  await page.fill('#login-form [name=email]', email);
  await page.fill('#login-form [name=password]', password);
  await page.click(`#login-form button[value=${create ? 'signup' : 'login'}]`);
  await page.waitForSelector('.session-user');
  await page.waitForSelector('.palette-item');
}
