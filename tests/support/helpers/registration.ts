import { expect, test, type Page } from '@playwright/test';
import { getCredentials } from '../credentials';
import type { JourneyOptions, Payer } from '../journey-options';
import { openRoute, waitForApiQuiet } from './nav-helper';
import { currentOtp } from './otp-default';
import { registerEmergencyPatient, sendToTriage, type TestPatient } from './patient-helper';
import { freshCandidates, type RegistryPatient } from './registry';

export type JourneyPatient = TestPatient & { crId: string; payer: Payer };

const exact = (label: string) => new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
const selectOffering = (page: Page, label: string) => page.locator('select').filter({ has: page.locator('option', { hasText: exact(label) }) });

// Verifies with "Override OTP" so nothing is ever sent to the patient's own phone.
// Override verification accepts any 10-digit Kenyan number and the default OTP. UAT limits requests per
// phone, so use the numbers in REGISTRY_OTP_PHONE first and then freshly generated ones.
const randomPhone = () => `07${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

async function verifyByOverride(page: Page): Promise<void> {
  const configured = (process.env.REGISTRY_OTP_PHONE || '').split(',').map((p) => p.trim()).filter(Boolean);
  const phones = [...configured, ...Array.from({ length: 4 }, randomPhone)];
  await page.getByText('Override OTP', { exact: true }).last().click();
  await selectOffering(page, 'Patient phone not accessible').last().selectOption({ label: 'Patient phone not accessible' });

  let sentTo = '';
  for (const phone of phones) {
    await page.getByPlaceholder('0712345678').fill(phone);
    const sent = page.waitForResponse((r) => r.url().includes('custom_send_otp'), { timeout: 30_000 });
    await page.getByRole('button', { name: 'Send OTP' }).click();
    if ((await sent).status() !== 429) {
      sentTo = phone;
      break;
    }
  }
  if (!sentTo) throw new Error(`OTP requests refused for all ${phones.length} numbers tried; wait 15 minutes`);
  const boxes = page.locator('input[maxlength="1"]').filter({ visible: true });
  await expect(boxes.first()).toBeVisible({ timeout: 20_000 });
  await boxes.first().click();
  await page.keyboard.type(await currentOtp(getCredentials()), { delay: 80 });
  await page.getByRole('button', { name: 'Verify' }).filter({ visible: true }).last().click();
}

// Looks the patient up in the registry and opens their profile. False if the registry has no such ID.
async function openProfile(page: Page, candidate: RegistryPatient): Promise<boolean> {
  await openRoute(page, '/registration');
  await page.getByPlaceholder('Search for patient by ID').fill(candidate.nationalId);
  const answer = page.waitForResponse((r) => r.url().includes('fetch_client_record'), { timeout: 30_000 });
  await page.getByRole('button', { name: 'Search', exact: true }).first().click();
  if (!(await (await answer).json())?.message?.total) return false;

  await page.getByText(/^[A-Z]+ [A-Z]\* /).first().click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await waitForApiQuiet(page);
  await verifyByOverride(page);
  await expect(page).toHaveURL(new RegExp(`patient-profile/${candidate.crId}`), { timeout: 30_000 });
  await waitForApiQuiet(page, 2_000, 20_000);
  return true;
}

// Picks the payment method on the patient profile. False if this patient isn't offered it.
async function choosePayer(page: Page, { payer, insurer }: JourneyOptions): Promise<boolean> {
  if (payer === 'CASH') {
    await page.getByText('Cash', { exact: true }).filter({ visible: true }).last().click();
    return true;
  }
  if (payer === 'SMART') {
    const tile = page.getByText('Smart Applications', { exact: true }).filter({ visible: true }).last();
    if (!(await tile.count())) return false;
    await tile.click();
    return true;
  }
  const label = payer === 'PRIVATE' ? insurer : payer;
  const select = selectOffering(page, label).first();
  if (!(await select.count())) return false;
  await select.selectOption({ label });
  return true;
}

// Registers a patient for the chosen payer and sends them to triage in the chosen service unit.
export async function registerForJourney(page: Page, options: JourneyOptions): Promise<JourneyPatient> {
  const { payer, unit } = options;
  test.info().annotations.push({ type: 'journey', description: `${payer} / ${unit}` });

  if (payer === 'EMERGENCY') {
    const patient = await registerEmergencyPatient(page);
    const crId = page.url().match(/patient-profile\/([^/?]+)/)![1];
    await sendToTriage(page, unit);
    return { ...patient, crId, payer };
  }

  const candidates = await freshCandidates(payer === 'POMSF');
  let notOffered = 0;
  for (const candidate of candidates) {
    if (!(await openProfile(page, candidate))) continue;
    if (!(await choosePayer(page, options))) {
      // Each attempt costs a verification; if several profiles lack it, the facility likely doesn't offer it.
      if (++notOffered >= 3) throw new Error(`${payer} was not offered on ${notOffered} patient profiles (does this facility accept it?)`);
      continue;
    }
    await waitForApiQuiet(page);
    // Seen on UAT: the profile says the gender is not set (blocking Send To Triage) although the record
    // has one. A refresh is tried first; the occurrence is kept on the report either way.
    const noGender = page.getByText('Patient gender is not set');
    if (await noGender.isVisible()) {
      test.info().annotations.push({ type: 'app bug', description: `${candidate.crId}: profile showed "gender is not set" after registration` });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitForApiQuiet(page, 3_000, 30_000);
      if (!page.url().includes(candidate.crId) || (await noGender.isVisible()) || !(await choosePayer(page, options))) continue;
      await waitForApiQuiet(page);
    }
    await sendToTriage(page, unit);
    const parts = candidate.name.split(' ');
    const lastName = parts.pop()!;
    return { firstName: parts.join(' '), lastName, crId: candidate.crId, payer };
  }
  throw new Error(`no patient could be registered for ${payer}: tried ${candidates.map((c) => c.crId).join(', ')}`);
}
