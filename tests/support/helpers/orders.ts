import { expect, type Locator, type Page } from '@playwright/test';
import { orderSection, pickSearchResult } from './consultation-ui';
import { openRoute, waitForApiQuiet } from './nav-helper';
import { selectFirstEnabledOption } from './queue-helper';

async function openOrders(page: Page, heading: string, placeholder: string): Promise<Locator> {
  await page.getByText('Procedures & Orders', { exact: true }).first().click();
  const section = orderSection(page, heading, placeholder);
  if (!(await section.isVisible())) await page.getByRole('heading', { name: heading }).click();
  await expect(section).toBeVisible({ timeout: 20_000 });
  return section;
}

export async function orderLabTest(page: Page, test: string): Promise<void> {
  const lab = await openOrders(page, 'Laboratory Orders', 'Search Test Templates');
  await pickSearchResult(lab, 'Search Test Templates', test);
  await selectFirstEnabledOption(lab.locator('select').filter({ has: page.locator('option[value=""][disabled]') }).first());
  await lab.getByRole('button', { name: 'Save' }).click();
  await expect(lab.getByText(new RegExp(test, 'i')).first()).toBeVisible({ timeout: 20_000 });
}

export async function orderProcedure(page: Page, procedure: string): Promise<void> {
  const section = await openOrders(page, 'Procedure Orders', 'Search Procedure Templates');
  await pickSearchResult(section, 'Search Procedure Templates', procedure);
  await section.locator('select').filter({ has: page.locator('option', { hasText: 'Set priority level' }) }).last().selectOption({ label: 'Normal' });
  const diagnosis = section.getByText('Select a diagnosis...').filter({ visible: true });
  if (await diagnosis.count()) {
    await diagnosis.last().click();
    await page.getByText(/8A80|migraine/i).filter({ visible: true }).last().click({ timeout: 8_000 }).catch(() => {});
    await page.keyboard.press('Escape');
  }
  const notes = section.getByPlaceholder('Type notes here');
  if (await notes.count()) await notes.last().fill('QA regression: procedure without pre-auth');
  await section.getByRole('button', { name: 'Save', exact: true }).last().click();
  // The saved order is listed in the section's "Summary" panel as Unconfirmed.
  await expect(section.getByText('Unconfirmed').first()).toBeVisible({ timeout: 20_000 });
  await expect(section.getByText(new RegExp(procedure, 'i')).first()).toBeVisible();
}

// Adds a participant, records the outcome and report, and completes the procedure.
export async function completeProcedure(page: Page, crId: string, procedureId: string): Promise<void> {
  await openRoute(page, `/conduct-procedure/${crId}?procedure=${procedureId}&source=procedures`);
  await waitForApiQuiet(page, 3_000, 30_000);
  const start = page.getByRole('button', { name: 'Start Procedure' }).filter({ visible: true });
  if (await start.count()) {
    await start.first().click();
    await waitForApiQuiet(page, 3_000, 30_000);
  }
  const who = page.getByPlaceholder('Type name to search...').filter({ visible: true }).first();
  await who.scrollIntoViewIfNeeded();
  await who.pressSequentially('Thomas', { delay: 60 });
  await page.waitForTimeout(3_500);
  const box = (await who.boundingBox())!;
  await page.mouse.click(box.x + 80, box.y + box.height + 22);
  await page.locator('select').filter({ has: page.locator('option', { hasText: 'Select designation' }) }).first().selectOption({ label: 'Medical Officer' });
  await page.getByRole('button', { name: 'Save Participants' }).click();
  await waitForApiQuiet(page, 3_000, 30_000);

  await page.locator('select').filter({ has: page.locator('option', { hasText: 'Select outcome' }) }).last().selectOption({ label: 'Procedure Completed' });
  await page.getByPlaceholder(/Write a comprehensive procedure report/).fill('QA regression: wound cleaned and dressed, no complications. Test record.');
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).last().click();
  await waitForApiQuiet(page, 3_000, 30_000);
  await page.getByRole('button', { name: 'Complete Procedure' }).filter({ visible: true }).first().click();
  const confirm = page.locator('.fixed, [role=dialog]').getByRole('button', { name: /^(Confirm|Yes|Complete|Proceed)/ }).filter({ visible: true });
  await confirm.last().click({ timeout: 6_000 }).catch(() => {});
  await waitForApiQuiet(page, 3_000, 30_000);
}
