import { expect, type Page } from '@playwright/test';
import { openRoute, waitForApiQuiet } from './nav-helper';

export async function openPatientAccount(page: Page, crId: string, tab: 'Patient Bill' | 'Claims' = 'Patient Bill'): Promise<void> {
  await openRoute(page, `/patient-account-details/${crId}?tab=${tab.replace(' ', '+')}`);
  await waitForApiQuiet(page, 2_000, 25_000);
}

const billRows = (page: Page) => page.locator('tbody tr').filter({ hasText: /BILL-/ });

export async function closeDraftBills(page: Page, crId: string): Promise<number> {
  await openPatientAccount(page, crId);
  await expect(billRows(page).first()).toBeVisible({ timeout: 30_000 });
  const drafts = billRows(page).filter({ hasText: 'Draft' });
  let closed = 0;
  for (let count = await drafts.count(); count > 0; count = await drafts.count()) {
    await drafts.first().getByText('Action').click();
    await page.getByText('Close Bill', { exact: true }).filter({ visible: true }).first().click();
    const confirm = page.getByRole('button', { name: /^(Yes|Confirm|OK|Proceed|Close Bill)/ }).filter({ visible: true });
    await confirm.last().click({ timeout: 5_000 }).catch(() => {});
    await expect(drafts).toHaveCount(count - 1, { timeout: 30_000 });
    closed++;
  }
  return closed;
}

// Outpatient POMSF claims are not drafted automatically; they come from the closed bill's Action menu.
export async function draftPomsfClaimFromBill(page: Page, crId: string): Promise<string> {
  await openPatientAccount(page, crId);
  await billRows(page).filter({ hasText: 'Closed' }).first().getByText('Action').click();
  const drafted = page.waitForResponse((r) => r.url().includes('create_pomsf_draft_claim'), { timeout: 30_000 });
  await page.getByText('Draft POMSF Claim', { exact: true }).filter({ visible: true }).first().click();
  const message = (await (await drafted).json())?.message;
  expect(message?.name, `draft claim: ${JSON.stringify(message)}`).toBeTruthy();
  return message.name;
}
