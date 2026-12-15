import { expect, type Page } from '@playwright/test';
import { openRoute } from './nav-helper';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';
// Must be one of the test user's triage rooms, otherwise the patient never shows in their queue.
export const TRIAGE_UNIT = process.env.TRIAGE_UNIT || 'OPD';

export type TestPatient = { firstName: string; lastName: string };

// Name validators accept letters and spaces only, so uniqueness comes from random letters.
export function uniqueLetters(length = 6): string {
  return Array.from({ length }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
}

export async function registerEmergencyPatient(page: Page): Promise<TestPatient> {
  const patient = { firstName: `Qa${uniqueLetters()}`, lastName: `Auto${uniqueLetters()}` };

  await openRoute(page, '/manual-registration');
  await page.locator('#first-name').fill(patient.firstName);
  await page.locator('#last-name').fill(patient.lastName);
  await page.locator('#gender').selectOption('female');
  // An adult DOB keeps the triage vitals form on adult ranges (no pediatric z-score/PEWS).
  await page.locator('#dob').fill('1990-05-15');
  await page.getByTestId('register-submit-btn').click();

  await expect(page).toHaveURL(/#\/patient-profile\/[^/?]+/, { timeout: 20_000 });
  await expect(page.getByText(new RegExp(patient.firstName, 'i')).first()).toBeVisible();
  return patient;
}

// Must be called on the patient's profile page, which registerEmergencyPatient leaves you on.
export async function sendToTriage(page: Page, unit = TRIAGE_UNIT): Promise<void> {
  // Cash is the default payment method on the profile page.
  await page.getByRole('button', { name: 'Send To Triage' }).click();
  await expect(page.getByText('Assign Triage', { exact: true })).toBeVisible();

  // The triage and destination selects share id="serviceUnits"; the first is the triage unit,
  // and it defaults to the first unit in the list rather than the user's room.
  const triageUnit = page.locator('select#serviceUnits').first();
  const wanted = triageUnit.locator('option').filter({ hasText: new RegExp(`^\\s*${unit} -Triage`) });
  await expect(wanted, `no "${unit} -Triage" option in Assign Triage`).toHaveCount(1, { timeout: 15_000 });
  await triageUnit.selectOption((await wanted.getAttribute('value'))!);

  await page.getByRole('button', { name: 'Assign Triage' }).click();

  // Non-emergency visits may get the SHR consent modal; emergency visits skip it.
  const skipConsent = page.getByRole('button', { name: 'Skip', exact: true });
  const assigned = page.getByText('Patient has been successfully sent to triage');
  await expect(skipConsent.or(assigned)).toBeVisible({ timeout: 20_000 });
  if (await skipConsent.isVisible()) await skipConsent.click();

  await expect(assigned).toBeVisible();
  await expect(page).toHaveURL(/#\/registration/, { timeout: 10_000 });
}

export async function searchTriageQueue(page: Page, patient: TestPatient): Promise<void> {
  // App quirk: the queue layout depends on a facility setting that loads separately. Until it arrives the
  // old table (with a different search box) is shown, sometimes for good, so reopen until the columns appear.
  const search = page.getByPlaceholder('Search patient', { exact: true });
  await openRoute(page, '/triage');
  await expect(async () => {
    if (await search.isVisible()) return;
    // A refresh usually brings the columns. It can also land on "Unauthorized" (roles not loaded yet),
    // in which case go back in through Home.
    await page.reload({ waitUntil: 'domcontentloaded' });
    const shown = await search.waitFor({ timeout: 12_000 }).then(() => true, () => false);
    if (!shown) {
      if (!/#\/triage/.test(page.url())) await openRoute(page, '/triage');
      await expect(search).toBeVisible({ timeout: 8_000 });
    }
  }, 'triage queue kept showing the old table layout').toPass({ timeout: 120_000 });
  await search.fill(patient.firstName);
  // Search is debounced by 1s and the queue polls, so allow time for the card to appear.
  await expect(page.getByText(patientNamePattern(patient)).first()).toBeVisible({ timeout: 30_000 });
}

export function patientNamePattern(patient: TestPatient): RegExp {
  return new RegExp(`${patient.firstName}.*${patient.lastName}`, 'i');
}
