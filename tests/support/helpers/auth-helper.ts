import { expect, type Page } from '@playwright/test';
import type { Credentials } from '../credentials';
import { rotateOtpPhone } from './otp-phone';
import { currentOtp } from './otp-default';

type LoginCredentials = Credentials;

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';
const MAX_PHONE_ROTATIONS = 4;

// Consent state lives in memory, so the modal gates the login API call on every fresh page load.
export async function acceptLoginConsentIfShown(page: Page): Promise<void> {
  const checkbox = page.getByTestId('login-consent-checkbox');
  try {
    await checkbox.waitFor({ state: 'visible', timeout: 5_000 });
  } catch {
    return;
  }
  await checkbox.check();
  await page.getByTestId('login-consent-continue').click();
  await checkbox.waitFor({ state: 'hidden' });
}

export async function submitCredentials(page: Page, username: string, password: string): Promise<void> {
  await page.locator('input[name="email"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await acceptLoginConsentIfShown(page);
}

// Submits valid credentials until the OTP screen appears, moving the user to a spare phone number
// whenever UAT answers "Too many OTP requests".
export async function reachOtpScreen(page: Page, credentials: LoginCredentials): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    await page.goto(BASE_URL);
    await submitCredentials(page, credentials.username, credentials.password);

    const rateLimited = page.getByText(/Too many OTP requests/);
    const otpBoxes = page.locator('input[maxlength="1"]').first();
    await expect(otpBoxes.or(rateLimited).first()).toBeVisible({ timeout: 20_000 });
    if (!(await rateLimited.isVisible())) break;
    if (attempt >= MAX_PHONE_ROTATIONS) throw new Error('OTP still rate-limited after rotating through every spare phone number');

    const phone = await rotateOtpPhone(credentials);
    console.log(`OTP rate limit hit; moved ${credentials.username} to ${phone}`);
  }
  await page.waitForURL('**/otp-verify', { timeout: 15_000 });
}

export async function login(page: Page, credentials: LoginCredentials): Promise<void> {
  await reachOtpScreen(page, credentials);

  // Fill OTP inputs
  const otpInputs = page.locator('input[maxlength="1"]');
  const digits = (await currentOtp(credentials)).split('');
  for (let i = 0; i < digits.length; i++) {
    await otpInputs.nth(i).fill(digits[i]);
  }

  await page.getByRole('button', { name: /verify/i }).click();
  await page.waitForURL('**/home', { timeout: 15_000 });
}

export async function loginWithStorageState(
  page: Page,
  storageStatePath: string
): Promise<void> {
  const context = page.context();
  await context.storageState({ path: storageStatePath });
}
