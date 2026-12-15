import { expect, type Page } from '@playwright/test';
import { openRoute, waitForApiQuiet } from './nav-helper';

const STORE = process.env.PHARMACY_STORE || 'Main Pharmacy';

// The pharmacy screen has to be entered through the queue: opened by direct link it has no queue state
// and the store list stays empty.
async function openFromQueue(page: Page, crId: string): Promise<void> {
  await openRoute(page, '/pharmacy?type=outpatient');
  await waitForApiQuiet(page, 2_000, 25_000);
  const search = page.getByPlaceholder(/Search patient Or/i);
  const row = page.locator('tbody tr').filter({ hasText: new RegExp(crId, 'i') }).first();
  // Typing before the queue has loaded is ignored, so retype until the row shows.
  await expect(async () => {
    await search.fill('');
    await search.pressSequentially(crId, { delay: 30 });
    await expect(row).toBeVisible({ timeout: 8_000 });
  }, `${crId} is not in the pharmacy queue`).toPass({ timeout: 60_000 });
  await row.getByText('View', { exact: true }).click();
  // Queue-order enforcement asks for a reason when this isn't the next patient in line.
  const details = page.getByText('Pharmacy Details').first();
  const override = page.getByRole('button', { name: 'Override & Proceed' });
  await expect(details.or(override).first()).toBeVisible({ timeout: 30_000 });
  if (await override.isVisible()) {
    await page.getByRole('button', { name: /Administrative/ }).click();
    await override.click();
  }
  await expect(details).toBeVisible({ timeout: 30_000 });
  await waitForApiQuiet(page, 3_000, 30_000);
}

// Matches the doctor's order to stock, bills it and hands it out.
export async function dispensePrescription(page: Page, crId: string): Promise<void> {
  await openFromQueue(page, crId);
  // Matching is only needed while the doctor's order is unmatched; a rerun may find it already staged.
  const match = page.getByRole('button', { name: 'Auto-match All' });
  if (await match.isVisible()) {
    const store = page.locator('select').filter({ has: page.locator('option', { hasText: 'Dispense from' }) }).first();
    await expect(store.locator('option', { hasText: STORE })).toHaveCount(1, { timeout: 20_000 });
    await store.selectOption({ label: STORE });
    await waitForApiQuiet(page, 2_000, 20_000);
    await match.click();
    await waitForApiQuiet(page, 3_000, 40_000);
  }

  const bill = page.getByRole('button', { name: 'Bill Medications' });
  await expect(bill, 'nothing was staged for billing (no stock match?)').toBeVisible({ timeout: 30_000 });
  await bill.click();
  const confirm = page.getByRole('button', { name: /^(Yes|Confirm|Proceed|OK)/ }).filter({ visible: true });
  await confirm.last().click({ timeout: 5_000 }).catch(() => {});
  await waitForApiQuiet(page, 4_000, 45_000);

  await page.getByRole('button', { name: /Prescription Dispense/ }).click();
  const dispense = page.getByRole('button', { name: 'Dispense Medications' });
  await expect(dispense).toBeVisible({ timeout: 30_000 });
  await dispense.click();
  const done = page.waitForResponse((r) => r.request().method() === 'POST' && /dispens/i.test(r.url()) && !/fetch|check_/i.test(r.url()), { timeout: 90_000 });
  await page.getByRole('button', { name: 'Yes, Dispense' }).click();
  // Some dispensations ask for patient verification; UAT offers a bypass, so nothing is sent to the patient.
  await page.getByRole('button', { name: /Skip Verification/i }).filter({ visible: true }).last().click({ timeout: 10_000 }).catch(() => {});
  const reply = await done;
  expect(reply.status(), `dispense failed: ${(await reply.text()).slice(0, 300)}`).toBe(200);
  await waitForApiQuiet(page, 3_000, 30_000);
}
