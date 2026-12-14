import { expect, type Page } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';

// Waits until the page has gone `quietMs` without an API response. Used before clicks that navigate,
// so they don't collide with background refreshes, and before in-app navigation so roles have loaded.
export async function waitForApiQuiet(page: Page, quietMs = 1_500, timeoutMs = 15_000): Promise<void> {
  let last = Date.now();
  const onResponse = (r: { url(): string }) => { if (r.url().includes('/api/')) last = Date.now(); };
  page.on('response', onResponse);
  try {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() - last < quietMs && Date.now() < deadline) await page.waitForTimeout(250);
  } finally {
    page.off('response', onResponse);
  }
}

// App bug: cold-loading a role-protected route (goto/reload straight onto it) lands on /#/unauthorize
// because the router checks roles before they've loaded, and even after Home renders the roles can
// still be in flight. Load Home fresh, let its requests settle, navigate in-app, and retry if refused.
export async function openRoute(page: Page, route: string): Promise<void> {
  const hash = route.startsWith('/') ? `#${route}` : route;
  const target = new RegExp(hash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  for (let attempt = 1; ; attempt++) {
    await page.goto(`${BASE_URL}/#/home`, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Notifications' })).toBeVisible({ timeout: 20_000 });
    await waitForApiQuiet(page, 1_000, 10_000);
    await page.evaluate((h) => { window.location.hash = h; }, hash);
    // The guard redirects to /#/unauthorize asynchronously, so let the new route settle before judging.
    await waitForApiQuiet(page, 1_000, 10_000);
    const refused = page.getByText('You do not have enough permissions to access this section.');
    if (!(await refused.isVisible()) && target.test(page.url())) return;
    if (attempt >= 3) throw new Error(`${route} kept showing Unauthorized after ${attempt} attempts`);
  }
}
