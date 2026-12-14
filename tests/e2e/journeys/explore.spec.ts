// Temporary: proves the dispensing helper on an already staged patient.
import { test } from '../../support/fixtures';
import { dispensePrescription } from '../../support/helpers/pharmacy';

test('dispense helper', async ({ authenticatedPage: page }) => {
  test.setTimeout(300_000);
  page.on('response', async (r) => {
    if (r.request().method() === 'POST' && /pharmacy|charge_sheet|bill/i.test(r.url()) && !/fetch|get_|check_/.test(r.url())) console.log('API', r.status(), r.url().split('.').pop(), (await r.text().catch(() => '')).replace(/<[^>]+>/g, '').slice(0, 200));
  });
  await dispensePrescription(page, process.env.EXPLORE_PID!);
});
