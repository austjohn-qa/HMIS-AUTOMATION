import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { login } from '../helpers/auth-helper';
import { waitForApiQuiet } from '../helpers/nav-helper';
import { getCredentials } from '../credentials';

type AuthFixture = { authenticatedPage: Page };
type WorkerAuthFixture = { workerPage: Page };

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';
const SESSION_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.auth/uat-session.json');

type SavedSession = {
  storageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  sessionStorage: Record<string, string>;
};

// Frappe sessions expire after 6 hours by default; don't reuse one that's close to that.
const MAX_SESSION_AGE_MS = 5 * 60 * 60 * 1000;

const contextOptions = { viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: true };

// The app keeps part of its login in sessionStorage, which Playwright's storageState doesn't capture.
async function saveSession(page: Page): Promise<void> {
  const session: SavedSession = {
    storageState: await page.context().storageState(),
    sessionStorage: await page.evaluate(() => ({ ...sessionStorage }))
  };
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(session));
}

async function restoreSession(browser: Browser): Promise<Page | null> {
  if (!fs.existsSync(SESSION_FILE)) return null;
  if (Date.now() - fs.statSync(SESSION_FILE).mtimeMs > MAX_SESSION_AGE_MS) {
    fs.rmSync(SESSION_FILE, { force: true });
    return null;
  }
  const session: SavedSession = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));

  const context = await browser.newContext({ ...contextOptions, storageState: session.storageState });
  await context.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) sessionStorage.setItem(key, value);
  }, session.sessionStorage);
  const page = await context.newPage();

  await page.goto(`${BASE_URL}/#/home`);
  // Wait for a positive signal either way: the app shell renders before the auth guard redirects.
  const loggedInHeader = page.getByRole('button', { name: 'Notifications' });
  const loginForm = page.locator('input[name="password"]');
  // The header renders from the cached token before the server answers, so let the first API calls
  // finish (an expired session gets bounced to the login form) before trusting it.
  const stillLoggedIn = await expect(loggedInHeader.or(loginForm))
    .toBeVisible({ timeout: 20_000 })
    .then(() => waitForApiQuiet(page, 1_500, 15_000))
    .then(async () => (await loggedInHeader.isVisible()) && !(await loginForm.isVisible()))
    .catch(() => false);
  if (stillLoggedIn) return page;

  await context.close();
  fs.rmSync(SESSION_FILE, { force: true });
  return null;
}

// The SHR "Patient Consent (CMP)" request can pop up at any point in a visit; always skip it.
async function skipCmpConsentWhenShown(page: Page): Promise<void> {
  const title = page.getByText('Patient Consent (CMP)');
  await page.addLocatorHandler(title, async () => {
    const modal = page.locator('div').filter({ has: title }).filter({ has: page.getByRole('button', { name: 'Skip', exact: true }) }).last();
    await modal.getByRole('button', { name: 'Skip', exact: true }).click();
    await expect(title).toBeHidden();
  });
}

// UAT allows only a few OTP requests per 15 minutes. Each worker reuses the saved session, and a
// restart after a failed test reuses it too, so a run normally sends at most one OTP.
export const test = base.extend<AuthFixture, WorkerAuthFixture>({
  workerPage: [
    async ({ browser }, use) => {
      let page = await restoreSession(browser);
      if (!page) {
        page = await (await browser.newContext(contextOptions)).newPage();
        await login(page, getCredentials());
        await saveSession(page);
      }
      await skipCmpConsentWhenShown(page);
      await use(page);
      await page.context().close();
    },
    { scope: 'worker' }
  ],

  authenticatedPage: async ({ workerPage }, use, testInfo) => {
    await use(workerPage);
    // The shared context isn't Playwright-managed, so capture failure evidence manually.
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('failure', {
        body: await workerPage.screenshot({ fullPage: true }),
        contentType: 'image/png'
      });
    }
  }
});
