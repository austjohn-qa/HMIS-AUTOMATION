import { expect, test, type Locator, type Page } from '@playwright/test';
import { openRoute, waitForApiQuiet } from './nav-helper';
import { patientNamePattern, type TestPatient } from './patient-helper';

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Triage and consultation queues render one column per room/unit: an <h2> "<title> N Patients"
// sitting next to its Check In / Check Out button.
export function queueColumnHeading(page: Page, title: string): Locator {
  return page.getByRole('heading', { level: 2, name: new RegExp(`^${escapeRegExp(title)}\\b`) });
}

export function queueColumnButton(page: Page, title: string, name: 'Check In' | 'Check Out'): Locator {
  return queueColumnHeading(page, title).locator('..').getByRole('button', { name });
}

export const roomCheckInBanner = (page: Page) =>
  page.getByText('Room check-in required: Please check into a room to begin serving the queue');

// The column first renders "Check In", then re-renders as "Check Out" once the current room is
// fetched, so retry until one of the two states holds.
export async function checkIntoQueueColumn(page: Page, title: string): Promise<void> {
  const checkOut = queueColumnButton(page, title, 'Check Out');
  const confirmDialog = page.getByText('Confirm Room Check-In');
  await expect(async () => {
    if ((await checkOut.isVisible()) || (await confirmDialog.isVisible())) return;
    await queueColumnButton(page, title, 'Check In').click({ timeout: 3_000 });
    await expect(confirmDialog).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });

  if (await confirmDialog.isVisible()) await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(checkOut).toBeVisible({ timeout: 15_000 });
}

// Resolves once the queue has asked the backend which room this user is checked into; until then
// every column shows the default "Check In" state regardless of the real one.
export function currentRoomLoaded(page: Page): Promise<unknown> {
  return page
    .waitForResponse((r) => r.url().includes('get_current_checked_in_room'), { timeout: 20_000 })
    .catch(() => null);
}

export async function openQueue(page: Page, route: string): Promise<void> {
  const loaded = currentRoomLoaded(page);
  await openRoute(page, route);
  await loaded;
}

export async function checkOutOfQueueColumn(page: Page, title: string): Promise<void> {
  const checkOut = queueColumnButton(page, title, 'Check Out');
  if (await checkOut.isVisible()) await checkOut.click();
  await expect(queueColumnButton(page, title, 'Check In')).toBeVisible({ timeout: 15_000 });
  await expect(roomCheckInBanner(page)).toBeVisible({ timeout: 15_000 });
}

export async function selectFirstEnabledOption(select: Locator): Promise<string> {
  const option = select.locator('option:not([disabled]):not([value=""])').first();
  await expect(option).toBeAttached({ timeout: 15_000 });
  const label = (await option.textContent())?.trim() ?? '';
  // Some selects use bare <option>Normal</option> with no value attribute.
  const value = await option.getAttribute('value');
  await select.selectOption(value !== null ? value : { label });
  return label;
}

// Clicks the patient's Start button and gets past queue-order enforcement if they're not next in line.
export async function startPatientFromQueue(page: Page, patient: TestPatient, landedOn: Locator): Promise<void> {
  // Queues keep patients from earlier runs, so click Start on this patient's own card.
  const name = page.getByRole('heading', { level: 3, name: patientNamePattern(patient) });
  const card = page.locator('div').filter({ has: name }).filter({ has: page.getByRole('button', { name: 'Start' }) }).last();
  await expect(card).toBeVisible({ timeout: 30_000 });

  // App bug: the consultation queue's getCurrentRoom() calls router.replace() on every refresh with
  // no "navigating" guard (triage has one), which can cancel the navigation after Start or after the
  // queue override. Retry the whole sequence, and record how many attempts it took.
  const override = page.getByRole('button', { name: 'Override & Proceed' });
  let attempts = 0;
  await expect(async () => {
    if (await landedOn.isVisible()) return;
    attempts++;
    if (!(await override.isVisible())) {
      await waitForApiQuiet(page);
      await card.getByRole('button', { name: 'Start' }).click({ timeout: 5_000 });
      await expect(override.or(landedOn).first()).toBeVisible({ timeout: 8_000 });
    }
    if (await override.isVisible()) {
      // Queue-order enforcement asks for a reason when this isn't the next patient in line.
      await page.getByRole('button', { name: /Administrative/ }).click();
      await waitForApiQuiet(page);
      await override.click();
    }
    await expect(landedOn).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  if (attempts > 1) {
    test.info().annotations.push({ type: 'app bug', description: `opening the patient took ${attempts} attempts (navigation cancelled by queue refresh)` });
  }
}
