import { expect, test, type Page } from '@playwright/test';
import { openConsultationQueue, consultationReady, pickSearchResult, selectPreferredOption } from './consultation-ui';
import type { ConsultationTarget } from './journey-helper';
import { checkIntoQueueColumn, startPatientFromQueue } from './queue-helper';
import { getOwnHwrId } from './practitioner-helper';
import type { TestPatient } from './patient-helper';

const DRUG = process.env.DRUG || 'paracetamol 500';
// Migraine by default: a malaria diagnosis adds pregnancy and exposure questions to the sign-off dialog.
const DIAGNOSIS = process.env.JOURNEY_DIAGNOSIS || 'migraine';
const DIAGNOSIS_PICK = process.env.JOURNEY_DIAGNOSIS_PICK || 'Migraine, unspecified';
const literal = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

export async function startConsultation(page: Page, patient: TestPatient, target: ConsultationTarget): Promise<void> {
  await openConsultationQueue(page, target.clinic);
  await checkIntoQueueColumn(page, target.room);
  await openConsultationQueue(page, target.clinic);
  await page.getByPlaceholder('Search patient', { exact: true }).fill(patient.firstName);
  const start = page.getByRole('button', { name: 'Start Consultation', exact: true });
  await startPatientFromQueue(page, patient, start.or(consultationReady(page)).first());
  // The first click sometimes answers "Error starting consultation, please try again".
  await expect(async () => {
    if (await start.isVisible()) await start.click();
    await expect(start).toBeHidden({ timeout: 8_000 });
  }).toPass({ timeout: 40_000 });
  await expect(consultationReady(page)).toBeVisible({ timeout: 20_000 });
}

export async function addDiagnosis(page: Page): Promise<void> {
  await page.getByText('Clinical Notes', { exact: true }).first().click();
  await page.getByText('Clinical Diagnosis', { exact: true }).click();
  const search = page.getByPlaceholder('Search for diagnosis...');
  await search.click();
  await search.pressSequentially(DIAGNOSIS, { delay: 80 });
  const result = page.locator('.ctw-window').getByText(literal(DIAGNOSIS_PICK)).first();
  await expect(result, `no ICD-11 entity "${DIAGNOSIS_PICK}"`).toBeVisible({ timeout: 25_000 });
  await result.click();
  const row = page.getByRole('row').filter({ hasText: literal(DIAGNOSIS_PICK) }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole('checkbox').nth(1).check();
  await page.getByRole('button', { name: /^Save Diagnosis/ }).click();
  await expect(page.getByRole('button', { name: 'Save Diagnosis ...' })).toHaveCount(0, { timeout: 15_000 });
}

export async function prescribe(page: Page): Promise<string> {
  await page.getByText('Prescription', { exact: true }).first().click();
  const drug = await pickSearchResult(page.locator('body'), 'Search Drugs', DRUG);
  await page.getByPlaceholder('Qty').fill('1');
  await selectPreferredOption(page.locator('#route'), /^\s*Oral\b/i);
  await selectPreferredOption(page.locator('#frequency'), /^\s*OD\b/);
  await page.getByPlaceholder('#', { exact: true }).fill('1');
  await page.locator('select:not(#frequency):not(#route)').filter({ has: page.locator('option', { hasText: /^\s*Month\s*$/ }) }).first().selectOption('Day');
  // The app can answer "Still checking malaria dosing for this drug", so try again until the drug is
  // listed; checking the list first avoids adding it twice.
  const listed = page.getByRole('cell', { name: new RegExp(DRUG.split(/\s+/).join('\\s*'), 'i') }).first();
  await expect(async () => {
    if (await listed.isVisible()) return;
    await page.getByRole('button', { name: '+ Add Prescription' }).click();
    await expect(listed).toBeVisible({ timeout: 10_000 });
  }, 'the prescription was never saved').toPass({ timeout: 60_000 });
  test.info().annotations.push({ type: 'drug', description: drug });
  return drug;
}

export async function signOff(page: Page): Promise<void> {
  const hwrId = await getOwnHwrId();
  await page.getByRole('button', { name: 'Sign Off' }).first().click();
  await expect(page.getByText(/Sign Off Consultation For/)).toBeVisible();
  await page.locator('#healthWorkerId').fill(hwrId);
  await page.locator('#Completed').check();
  const treated = page.locator('label').filter({ hasText: /^\s*Treated\s*$/ }).getByRole('checkbox');
  if (await treated.isVisible()) await treated.check();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page).toHaveURL(/#\/consultation(\?|$)/, { timeout: 30_000 });
}
