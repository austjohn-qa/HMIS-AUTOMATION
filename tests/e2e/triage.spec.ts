import { test, expect } from '../support/fixtures';
import { closeTestPatientVisits } from '../support/helpers/cleanup-helper';
import { openRoute } from '../support/helpers/nav-helper';
import { markMentalHealthNoneOfTheAbove } from '../support/helpers/journey-helper';
import type { Page } from '@playwright/test';
import {
  TRIAGE_UNIT,
  patientNamePattern,
  registerEmergencyPatient,
  searchTriageQueue,
  sendToTriage,
  type TestPatient
} from '../support/helpers/patient-helper';
import {
  checkIntoQueueColumn,
  checkOutOfQueueColumn,
  openQueue,
  queueColumnButton,
  queueColumnHeading,
  roomCheckInBanner,
  selectFirstEnabledOption,
  startPatientFromQueue
} from '../support/helpers/queue-helper';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';

const roomHeading = (page: Page, unit = TRIAGE_UNIT) => queueColumnHeading(page, unit);
const roomButton = (page: Page, name: 'Check In' | 'Check Out', unit = TRIAGE_UNIT) => queueColumnButton(page, unit, name);
const checkInBanner = roomCheckInBanner;
const ensureCheckedIn = (page: Page) => checkIntoQueueColumn(page, TRIAGE_UNIT);

async function openTriage(page: Page): Promise<void> {
  await openQueue(page, '/triage');
  await expect(roomHeading(page)).toBeVisible({ timeout: 20_000 });
}

test.describe('3. TRIAGE WORKFLOW — QUEUE', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await openTriage(page);
  });

  test('TC-TRG-001: Triage dashboard counters', async ({ authenticatedPage: page }) => {
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Triage');
    // Each DataCard renders its title and value as separate elements.
    for (const title of ['Patients in waiting', 'Patients attended to']) {
      const card = page.locator('div').filter({ hasText: new RegExp(`^\\s*${title}\\s*\\d+\\s*$`) }).last();
      await expect(card).toBeVisible();
    }
  });

  test('TC-TRG-002 / 002B / 003: Room check-in required, per-unit Check In, successful check-in', async ({ authenticatedPage: page }) => {
    await test.step('check out so the banner shows', async () => {
      await checkOutOfQueueColumn(page, TRIAGE_UNIT);
    });

    await test.step('every unit column has its own count and Check In button', async () => {
      const headings = page.getByRole('heading', { level: 2, name: /\d+\s*Patients?$/ });
      await expect(headings.first()).toBeVisible();
      for (const heading of await headings.all()) {
        // Each column carries its own check-in control (Check In, or Check Out for the room you're in).
        await expect(heading.locator('..').getByRole('button', { name: /^Check (In|Out)$/ })).toBeVisible();
      }
    });

    await test.step(`check in to ${TRIAGE_UNIT}`, async () => {
      await ensureCheckedIn(page);
      await expect(checkInBanner(page)).toBeHidden();
      await expect(page.getByText(new RegExp(`You are Signed in : ${TRIAGE_UNIT}`))).toBeVisible();
    });
  });

  test('TC-TRG-003B: Triage Queue vs Past Triages tabs', async ({ authenticatedPage: page }) => {
    await page.getByRole('tab', { name: 'Past Triages' }).click();
    await expect(page.getByRole('tab', { name: 'Past Triages' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByPlaceholder('Search patient', { exact: true })).toBeHidden();

    await page.getByRole('tab', { name: 'Triage Queue' }).click();
    await expect(page.getByRole('tab', { name: 'Triage Queue' })).toHaveAttribute('aria-selected', 'true');
    await expect(roomHeading(page)).toBeVisible();
  });

  test('TC-TRG-003C: Filter queue by unit', async ({ authenticatedPage: page }) => {
    const unitFilter = page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'All Units' }) });
    const option = unitFilter.getByRole('option', { name: new RegExp(`^${TRIAGE_UNIT}\\b`) });
    await unitFilter.selectOption({ label: (await option.textContent())!.trim() });

    await expect(roomHeading(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: /\d+\s*Patients?$/ })).toHaveCount(1);
  });

  test('TC-TRG-019: Empty queue state for an unmatched search', async ({ authenticatedPage: page }) => {
    await page.getByPlaceholder('Search patient', { exact: true }).fill('Zzqxnomatch');

    await expect(roomHeading(page)).toHaveText(/\b0\s*Patients?\s*$/, { timeout: 15_000 });
  });
});

// One patient walks through triage; each test depends on the previous one.
test.describe('3. TRIAGE WORKFLOW — PATIENT JOURNEY', () => {
  test.describe.configure({ mode: 'serial' });

  let patient: TestPatient;

  test.afterAll(async () => {
    if (patient) await closeTestPatientVisits(patient);
  });

  test.beforeAll(async ({ workerPage: page }) => {
    test.setTimeout(120_000);
    patient = await registerEmergencyPatient(page);
    await sendToTriage(page);
  });

  test('TC-TRG-003D / 018: Search finds the patient in the triage queue', async ({ authenticatedPage: page }) => {
    await openTriage(page);
    await ensureCheckedIn(page);
    await searchTriageQueue(page, patient);
  });

  test('TC-TRG-004 / 005: Start patient opens triage form with their details', async ({ authenticatedPage: page }) => {
    await startPatientFromQueue(page, patient, page.getByRole('button', { name: 'Submit Vitals' }));
    await expect(page).toHaveURL(/#\/triage-triage\//);

    await expect(page.getByText(patientNamePattern(patient)).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit Vitals' })).toBeVisible();
  });

  test('TC-TRG-007: Submit vitals without mandatory fields is rejected', async ({ authenticatedPage: page }) => {
    await page.getByRole('button', { name: 'Submit Vitals' }).click();

    await expect(page.locator('.el-notification').filter({ hasText: 'Temperature is required, Heart Rate is required' })).toBeVisible();
  });

  test('TC-TRG-008: BMI is auto-calculated from height and weight', async ({ authenticatedPage: page }) => {
    await page.getByPlaceholder('Height (cm)').fill('170');
    await page.getByPlaceholder('Height (cm)').press('Tab');
    await page.getByPlaceholder('Weight (kg)').fill('70');
    await page.getByPlaceholder('Weight (kg)').press('Tab');

    // 70 / 1.7² = 24.2 (the app rounds to one decimal).
    await expect(page.getByText('24.2', { exact: true })).toBeVisible();
  });

  test('TC-TRG-009: Out-of-range temperature is flagged', async ({ authenticatedPage: page }) => {
    const temperature = page.getByPlaceholder('Temperature (°C)');

    await temperature.fill('200');
    await expect(temperature).toHaveClass(/border-red-500/);

    await temperature.fill('37');
    await expect(temperature).toHaveClass(/border-green-500/);
  });

  test('TC-TRG-006: Submit vitals with mandatory fields', async ({ authenticatedPage: page }) => {
    await page.getByPlaceholder('Temperature (°C)').fill('37');
    await page.getByPlaceholder('Heart Rate (bpm)').fill('80');
    await markMentalHealthNoneOfTheAbove(page);
    await page.getByRole('button', { name: 'Submit Vitals' }).click();

    await expect(page.locator('.el-notification').filter({ hasText: 'Save Vitals' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByPlaceholder('Temperature (°C)')).toHaveValue('');
  });

  test('TC-TRG-010: Assign clinician requires clinic and room', async ({ authenticatedPage: page }) => {
    await page.getByRole('button', { name: 'Assign Clinician', exact: true }).click();

    await expect(
      page.locator('.el-notification').filter({ hasText: 'Please ensure that you have selected Service Unit and Service Point' })
    ).toBeVisible();
    await expect(page).toHaveURL(/#\/triage-triage\//);
  });

  test('TC-TRG-011: Assign clinician successfully', async ({ authenticatedPage: page }) => {
    const clinic = page.locator('select').filter({ has: page.locator('option', { hasText: 'Select target clinic' }) });
    const room = page.locator('select').filter({ has: page.locator('option', { hasText: 'Select Target Room' }) });

    const clinicLabel = await selectFirstEnabledOption(clinic);
    const roomLabel = await selectFirstEnabledOption(room);
    test.info().annotations.push({ type: 'assigned to', description: `${clinicLabel} / ${roomLabel}` });

    await page.getByRole('button', { name: 'Assign Clinician', exact: true }).click();

    await expect(page.locator('.el-notification--success, .el-notification').first()).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/#\/triage(\?|$)/, { timeout: 15_000 });

    // Once routed to a clinician the patient leaves the triage queue.
    await page.getByPlaceholder('Search patient', { exact: true }).fill(patient.firstName);
    await expect(roomHeading(page)).toHaveText(/\b0\s*Patients?\s*$/, { timeout: 30_000 });
  });
});
