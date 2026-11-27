import { test, expect } from '../support/fixtures';
import { getOwnHwrId } from '../support/helpers/practitioner-helper';
import { closeTestPatientVisits } from '../support/helpers/cleanup-helper';
import { openRoute } from '../support/helpers/nav-helper';
import type { Locator, Page } from '@playwright/test';
import { patientNamePattern, type TestPatient } from '../support/helpers/patient-helper';
import {
  checkIntoQueueColumn,
  checkOutOfQueueColumn,
  currentRoomLoaded,
  queueColumnButton,
  queueColumnHeading,
  roomCheckInBanner,
  selectFirstEnabledOption,
  startPatientFromQueue
} from '../support/helpers/queue-helper';
import { registerAndRouteToConsultation, type ConsultationTarget } from '../support/helpers/journey-helper';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';
// Catalogue items differ per facility; override these if UAT has no match.
const LAB_TEST = process.env.LAB_TEST || 'Full Blood Count';
const RADIOLOGY_TEST = process.env.RADIOLOGY_TEST || 'abdominal X-ray';
const DRUG = process.env.DRUG || 'paracetamol 500';
const DIAGNOSIS = process.env.DIAGNOSIS || 'malaria';
// The ICD-11 "Destination Entity" to pick from the results (not a "Word list" suggestion).
const DIAGNOSIS_PICK = process.env.DIAGNOSIS_PICK || 'Malaria, unspecified';

async function openConsultationQueue(page: Page, clinic: string): Promise<void> {
  await openRoute(page, '/consultation');
  const unitSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Service Unit/Clinic' }) });
  const option = unitSelect.locator('option').filter({ hasText: new RegExp(`^\\s*${clinic}\\b`) });
  await expect(option, `no "${clinic}" in the consultation unit switcher`).toHaveCount(1, { timeout: 20_000 });
  // Picking a unit re-asks the backend for the current room; wait so check-in state is real.
  const loaded = currentRoomLoaded(page);
  await unitSelect.selectOption((await option.getAttribute('value'))!);
  await loaded;
}

// Order sections are collapsible cards; the innermost div holding both the heading and the search box.
function orderSection(page: Page, heading: string, searchPlaceholder: string): Locator {
  return page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: heading }) })
    .filter({ has: page.getByPlaceholder(searchPlaceholder) })
    .last();
}

// DoctypeSearch: type, then click the first result row matching the term. The dropdown is teleported
// to <body> (so ancestors can't clip it), so rows are looked up page-wide; each row is a pointer-cursor div.
async function pickSearchResult(scope: Locator, placeholder: string, term: string): Promise<string> {
  await scope.getByPlaceholder(placeholder).fill(term);
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const row = scope.page().locator('body > div div[style*="cursor: pointer"]').filter({ hasText: pattern }).first();
  await expect(row, `no search results for "${term}"`).toBeVisible({ timeout: 15_000 });
  // The mousedown handler that selects the option sits on the row's text element, not the row itself.
  const option = row.getByText(pattern).first();
  const label = (await option.textContent())?.trim() ?? term;
  await option.click();
  await expect(row).toBeHidden();
  return label;
}

// Picks the first enabled option matching `preferred`, else the first enabled option.
async function selectPreferredOption(select: Locator, preferred: RegExp): Promise<string> {
  const match = select.locator('option:not([disabled])').filter({ hasText: preferred }).first();
  if (await match.count()) {
    const label = (await match.textContent())!.trim();
    await select.selectOption({ label });
    return label;
  }
  return selectFirstEnabledOption(select);
}

const consultationReady = (page: Page) => page.getByRole('button', { name: 'Sign Off' }).first();

test.describe('4. CONSULTATION WORKFLOW — HAPPY PATH', () => {
  test.describe.configure({ mode: 'serial' });

  let patient: TestPatient;
  let target: ConsultationTarget;

  test.afterAll(async () => {
    if (patient) await closeTestPatientVisits(patient);
  });

  test.beforeAll(async ({ workerPage: page }) => {
    test.setTimeout(240_000);
    ({ patient, ...target } = await registerAndRouteToConsultation(page));
    test.info().annotations.push({ type: 'routed to', description: `${target.clinic} / ${target.room}` });
  });

  test('TC-CONS-001: Consultation queue loads with rooms for the clinic', async ({ authenticatedPage: page }) => {
    await openConsultationQueue(page, target.clinic);
    await expect(queueColumnHeading(page, target.room)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByPlaceholder('Search patient', { exact: true })).toBeVisible();
  });

  test('TC-CONS-002 / 003 / 004 / 006: Check-in required, confirm dialog, cancel keeps clinician checked out', async ({ authenticatedPage: page }) => {
    await checkOutOfQueueColumn(page, target.room);

    await queueColumnButton(page, target.room, 'Check In').click();
    await expect(page.getByText('Confirm Room Check-In')).toBeVisible();
    await expect(page.getByText(/You are about to check into a new consultation room/)).toBeVisible();

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Confirm Room Check-In')).toBeHidden();
    await expect(queueColumnButton(page, target.room, 'Check In')).toBeVisible();
    await expect(roomCheckInBanner(page)).toBeVisible();
  });

  test('TC-CONS-005: Confirm room check-in', async ({ authenticatedPage: page }) => {
    await checkIntoQueueColumn(page, target.room);
    await expect(roomCheckInBanner(page)).toBeHidden();
  });

  test('TC-CONS-007: Switching rooms checks out the previous room', async ({ authenticatedPage: page }) => {
    const rooms = page.getByRole('heading', { level: 2, name: /\d+\s*Patients?$/ });
    test.skip((await rooms.count()) < 2, 'the clinic has only one room');

    const otherRoom = (await rooms.allTextContents())
      .map((t) => t.replace(/\s*\d+\s*Patients?\s*$/, '').trim())
      .find((t) => t !== target.room)!;
    await checkIntoQueueColumn(page, otherRoom);
    await expect(queueColumnButton(page, target.room, 'Check In')).toBeVisible();

    await checkIntoQueueColumn(page, target.room);
    await expect(queueColumnButton(page, otherRoom, 'Check In')).toBeVisible();
  });

  test('TC-CONS-008: Patient card shows the routed patient', async ({ authenticatedPage: page }) => {
    await page.getByPlaceholder('Search patient', { exact: true }).fill(patient.firstName);
    const card = page.getByText(patientNamePattern(patient)).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Ticket #:/).first()).toBeVisible();
  });

  test('TC-CONS-009: Start opens the consultation page', async ({ authenticatedPage: page }) => {
    test.setTimeout(120_000);
    // After checking in/out on the same page the queue keeps re-replacing the route, which cancels
    // Start's navigation (suspected app bug); a freshly loaded queue doesn't do this.
    await openConsultationQueue(page, target.clinic);
    await page.getByPlaceholder('Search patient', { exact: true }).fill(patient.firstName);
    // The consultation page asks "Ready to begin?" before it creates the encounter.
    const startConsultation = page.getByRole('button', { name: 'Start Consultation', exact: true });
    await startPatientFromQueue(page, patient, startConsultation.or(consultationReady(page)).first());
    await expect(page).toHaveURL(/#\/view-[a-z-]*consultation\//i);
    if (await startConsultation.isVisible()) await startConsultation.click();
    await expect(consultationReady(page)).toBeVisible({ timeout: 20_000 });

    await expect(page.getByText(patientNamePattern(patient)).first()).toBeVisible();
  });

  test('TC-CONS-011 / 012: Create a laboratory order', async ({ authenticatedPage: page }) => {
    await page.getByText('Procedures & Orders', { exact: true }).first().click();
    await page.getByRole('heading', { name: 'Laboratory Orders' }).click();
    const lab = orderSection(page, 'Laboratory Orders', 'Search Test Templates');

    const testName = await pickSearchResult(lab, 'Search Test Templates', LAB_TEST);
    test.info().annotations.push({ type: 'lab test', description: testName });
    await selectFirstEnabledOption(lab.locator('select').filter({ has: page.locator('option[value=""][disabled]') }).first());
    await lab.getByRole('button', { name: 'Save' }).click();

    await expect(lab.getByText(new RegExp(LAB_TEST, 'i')).first()).toBeVisible({ timeout: 15_000 });
  });

  // Lab Results lists posted results, not orders; a new order shows as pending until the lab processes it.
  // Checking the posted result itself (TC-CONS-014) needs the lab workflow to post one first.
  test('TC-CONS-013: Lab Results shows the new order as pending', async ({ authenticatedPage: page }) => {
    test.info().annotations.push({ type: 'scope', description: 'pending state only; posted results need the lab module' });
    await page.getByText('Lab Results', { exact: true }).first().click();
    await expect(page.getByText('No Lab Results Available Yet')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/lab orders are currently being processed by the lab/)).toBeVisible();
  });

  test('TC-CONS-016: Create a radiology order', async ({ authenticatedPage: page }) => {
    await page.getByText('Procedures & Orders', { exact: true }).first().click();
    await page.getByRole('heading', { name: 'Radiology Orders' }).click();
    const radiology = orderSection(page, 'Radiology Orders', 'Search Procedure Templates');

    const testName = await pickSearchResult(radiology, 'Search Procedure Templates', RADIOLOGY_TEST);
    test.info().annotations.push({ type: 'radiology test', description: testName });
    // The modality picker ("Select modality") is optional; priority is the "Set priority level" select.
    const priority = radiology.locator('select').filter({ has: page.locator('option', { hasText: 'Set priority level' }) });
    await selectFirstEnabledOption(priority);
    await radiology.getByRole('button', { name: 'Save' }).click();

    await expect(radiology.getByText('No Radiology Orders Present')).toBeHidden({ timeout: 15_000 });
    await expect(radiology.getByText(new RegExp(RADIOLOGY_TEST, 'i')).first()).toBeVisible();
  });

  test('TC-CONS-025 / 026: Search and prescribe a medication', async ({ authenticatedPage: page }) => {
    await page.getByText('Prescription', { exact: true }).first().click();

    const drug = await pickSearchResult(page.locator('body'), 'Search Drugs', DRUG);
    test.info().annotations.push({ type: 'drug', description: drug });
    await page.getByPlaceholder('Qty').fill('1');
    await selectPreferredOption(page.locator('#route'), /^\s*Oral\b/i);
    await selectPreferredOption(page.locator('#frequency'), /^\s*OD\b/);
    await page.getByPlaceholder('#', { exact: true }).fill('5');
    // Duration unit: the only select offering exactly Day/Week/Hour/Month (Frequency also mentions weeks).
    await page.locator('select:not(#frequency):not(#route)').filter({ has: page.locator('option', { hasText: /^\s*Month\s*$/ }) }).first().selectOption('Day');
    await page.getByRole('button', { name: '+ Add Prescription' }).click();

    await expect(page.locator('.el-notification').filter({ hasText: 'Prescription saved successfully' })).toBeVisible({ timeout: 15_000 });
    // Listed as e.g. "GE10177 PARACETAMOL 500 MG", so match the words with flexible spacing.
    const drugName = new RegExp(DRUG.split(/\s+/).join('\\s*'), 'i');
    await expect(page.getByRole('cell', { name: drugName }).first()).toBeVisible();
    await expect(page.getByText('Unconfirmed prescriptions found. Please click on Sign Off')).toBeVisible();
  });

  // Sign Off needs a recorded diagnosis (Clinical Notes → Clinical Diagnosis, WHO ICD-11 coding tool),
  // the practitioner's Health Worker ID and a visit outcome. It confirms the orders and ends the visit.
  test('TC-CONS-039: Add diagnosis and sign off the consultation', async ({ authenticatedPage: page }) => {
    test.setTimeout(120_000);

    await test.step('record a primary diagnosis', async () => {
      await page.getByText('Clinical Notes', { exact: true }).first().click();
      await page.getByText('Clinical Diagnosis', { exact: true }).click();
      const search = page.getByPlaceholder('Search for diagnosis...');
      await search.click();
      await search.pressSequentially(DIAGNOSIS, { delay: 80 });

      const pattern = new RegExp(DIAGNOSIS_PICK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const result = page.locator('.ctw-window').getByText(pattern).first();
      const found = await result.waitFor({ timeout: 20_000 }).then(() => true, () => false);
      if (!found) {
        await test.info().attach('icd11-results.html', { body: await page.locator('.ctw-window').first().innerHTML(), contentType: 'text/html' });
      }
      expect(found, `no ICD-11 entity "${DIAGNOSIS_PICK}" for search "${DIAGNOSIS}"`).toBe(true);
      test.info().annotations.push({ type: 'diagnosis', description: (await result.textContent())?.trim() ?? DIAGNOSIS });
      await result.click();

      const pendingRow = page.getByRole('row').filter({ hasText: pattern }).first();
      await expect(pendingRow).toBeVisible({ timeout: 15_000 });
      // Row checkboxes: Confirmed, then Primary.
      await pendingRow.getByRole('checkbox').nth(1).check();
      await page.getByRole('button', { name: /^Save Diagnosis/ }).click();
      await expect(page.locator('.el-notification--error')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Save Diagnosis ...' })).toHaveCount(0, { timeout: 15_000 });
    });

    await test.step('sign off with Health Worker ID and outcome', async () => {
      const hwrId = await getOwnHwrId();

      await page.getByRole('button', { name: 'Sign Off' }).first().click();
      await expect(page.getByText(/Sign Off Consultation For/)).toBeVisible();
      await expect(page.getByText('Diagnosis required')).toBeHidden({ timeout: 15_000 });

      await page.locator('#healthWorkerId').fill(hwrId);
      await page.locator('#Completed').check();
      await page.locator('label').filter({ hasText: /^\s*Treated\s*$/ }).getByRole('checkbox').check();
      // Leaving the page after Sign Off can trip the "unsaved changes In Doctors Notes form" browser
      // confirm (notes are still saving); a clinician clicks OK, and Playwright would otherwise dismiss it.
      page.once('dialog', async (dialog) => {
        test.info().annotations.push({ type: 'app behaviour', description: `confirm after sign off: "${dialog.message()}"` });
        await dialog.accept();
      });
      await page.getByRole('button', { name: 'Confirm', exact: true }).click();

      await expect(page.locator('.el-notification').filter({ hasText: 'Invalid Practitioner ID' })).toHaveCount(0);
      await expect(page).toHaveURL(/#\/consultation(\?|$)/, { timeout: 30_000 });
    });

    await test.step('patient leaves the consultation queue', async () => {
      await openConsultationQueue(page, target.clinic);
      await page.getByPlaceholder('Search patient', { exact: true }).fill(patient.firstName);
      await expect(queueColumnHeading(page, target.room)).toHaveText(/\b0\s*Patients?\s*$/, { timeout: 30_000 });
    });
  });
});
