import { expect, type Page } from '@playwright/test';
import { openRoute } from './nav-helper';
import { TRIAGE_UNIT, registerEmergencyPatient, searchTriageQueue, sendToTriage, type TestPatient } from './patient-helper';
import { checkIntoQueueColumn, openQueue, queueColumnHeading, selectFirstEnabledOption, startPatientFromQueue } from './queue-helper';

// Consultation clinic to route patients to. Defaults to OPD: the dropdown's order (sorted by the app)
// changes over time, so "first option" can land on a specialist clinic such as Oncology.
const CONSULT_UNIT = process.env.CONSULT_UNIT || 'OPD';

export type ConsultationTarget = { clinic: string; room: string };

export async function openTriageQueue(page: Page): Promise<void> {
  await openQueue(page, '/triage');
  await expect(queueColumnHeading(page, TRIAGE_UNIT)).toBeVisible({ timeout: 20_000 });
  await checkIntoQueueColumn(page, TRIAGE_UNIT);
}

// Submit Vitals is gated by the Mental Health Assessment quick screen (patients 12+ or unknown age);
// on the happy path the patient reports none of the listed symptoms.
export async function markMentalHealthNoneOfTheAbove(page: Page): Promise<void> {
  const none = page.locator('label').filter({ hasText: /^\s*None of the above\s*$/ }).getByRole('checkbox').first();
  if (!(await none.isVisible())) return;
  await none.check();
  await expect(none).toBeChecked();
}

// Takes a patient already in the triage queue through vitals and Assign Clinician.
export async function triageToClinician(page: Page, patient: TestPatient): Promise<ConsultationTarget> {
  await openTriageQueue(page);
  await searchTriageQueue(page, patient);
  await startPatientFromQueue(page, patient, page.getByRole('button', { name: 'Submit Vitals' }));

  await page.getByPlaceholder('Temperature (°C)').fill('37');
  await page.getByPlaceholder('Heart Rate (bpm)').fill('80');
  // Weight is mandatory on the vitals form; height goes with it for BMI.
  await page.getByPlaceholder('Weight (kg)').fill('66');
  const height = page.getByPlaceholder('Height (cm)');
  if (await height.isVisible()) await height.fill('168');
  await markMentalHealthNoneOfTheAbove(page);
  await page.getByRole('button', { name: 'Submit Vitals' }).click();
  await expect(page.locator('.el-notification').filter({ hasText: 'Save Vitals' })).toBeVisible({ timeout: 15_000 });

  const clinicSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Select target clinic' }) });
  const roomSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Select Target Room' }) });

  let clinic: string;
  if (CONSULT_UNIT) {
    const option = clinicSelect.locator('option').filter({ hasText: new RegExp(`^\\s*${CONSULT_UNIT}\\b`) });
    await expect(option, `no "${CONSULT_UNIT}" clinic in Assign Clinician`).toHaveCount(1, { timeout: 15_000 });
    await clinicSelect.selectOption((await option.getAttribute('value'))!);
    clinic = CONSULT_UNIT;
  } else {
    clinic = await selectFirstEnabledOption(clinicSelect);
  }
  // Room labels can carry an age-range suffix, e.g. "Room 1 (18+)"; the queue column shows the bare name.
  const room = (await selectFirstEnabledOption(roomSelect)).replace(/\s*\(.*\)\s*$/, '');

  await page.getByRole('button', { name: 'Assign Clinician', exact: true }).click();
  await expect(page).toHaveURL(/#\/triage(\?|$)/, { timeout: 15_000 });
  return { clinic: clinic.replace(/\s*\(.*\)\s*$/, ''), room };
}

export async function registerAndRouteToConsultation(page: Page): Promise<{ patient: TestPatient } & ConsultationTarget> {
  const patient = await registerEmergencyPatient(page);
  await sendToTriage(page);
  const target = await triageToClinician(page, patient);
  return { patient, ...target };
}
