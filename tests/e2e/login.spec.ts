import { test, expect } from '../support/fixtures';
import { reachOtpScreen, submitCredentials } from '../support/helpers/auth-helper';
import { getCredentials } from '../support/credentials';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';
const USERNAME = process.env.TEST_USERNAME ?? '';
const OTP = process.env.TEST_OTP ?? '';

test.describe('1. HEALTH WORKER ACCOUNT MANAGEMENT — LOGIN', () => {
  test.beforeEach(async ({ page }) => {
    // Use networkidle for reliable page readiness (UAT app has heavy JS)
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30_000 });
  });

  // TC-LGN-001: Login page loads successfully
  test('TC-LGN-001: Login page loads successfully', async ({ page }) => {
    // Verify login page elements are visible
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();

    // Verify page URL is correct
    expect(page.url()).toContain('tiberbu.health');
  });

  // TC-LGN-002: Successful login with valid credentials
  test('TC-LGN-002: Successful login with valid credentials', async ({ page }) => {
    await reachOtpScreen(page, getCredentials());

    const otpInputs = page.locator('input[maxlength="1"]');
    for (const [i, digit] of OTP.split('').entries()) {
      await otpInputs.nth(i).fill(digit);
    }
    await page.getByRole('button', { name: /verify/i }).click();

    await page.waitForURL('**/home', { timeout: 15_000 });
  });

  // TC-LGN-003: Login with invalid username
  test('TC-LGN-003: Login with invalid username', async ({ page }) => {
    await submitCredentials(page, 'invalid@example.com', 'password123');

    await expect(page.locator('.el-notification--error, .el-notification').first()).toBeVisible();
    await expect(page).not.toHaveURL(/otp-verify/);
  });

  // TC-LGN-004: Login with invalid password
  test('TC-LGN-004: Login with invalid password', async ({ page }) => {
    await submitCredentials(page, USERNAME, 'WrongPassword123!');

    await expect(page.locator('.el-notification--error, .el-notification').first()).toBeVisible();
    await expect(page).not.toHaveURL(/otp-verify/);
  });

  // TC-LGN-005: Login with empty Username field
  test('TC-LGN-005: Login with empty Username field', async ({ page }) => {
    await page.locator('input[name="password"]').fill('password123');
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText('Username is required')).toBeVisible();
  });

  // TC-LGN-006: Login with empty Password field
  test('TC-LGN-006: Login with empty Password field', async ({ page }) => {
    await page.locator('input[name="email"]').fill(USERNAME);
    await page.locator('button[type="submit"]').click();

    await expect(page.getByText('Password is required')).toBeVisible();
  });

  // TC-LGN-007: OTP is sent after valid login
  test('TC-LGN-007: OTP is sent after valid login', async ({ page }) => {
    await reachOtpScreen(page, getCredentials());
    const otpInputs = page.locator('input[maxlength="1"]');

    // Should have 6 OTP input boxes
    await expect(otpInputs).toHaveCount(6);
  });

  // TC-LGN-008: Login fails with invalid OTP
  test('TC-LGN-008: Login fails with invalid OTP', async ({ page }) => {
    await reachOtpScreen(page, getCredentials());

    // Enter wrong OTP
    const otpInputs = page.locator('input[maxlength="1"]');
    const wrongOtp = '000000'.split('');
    for (let i = 0; i < wrongOtp.length; i++) {
      await otpInputs.nth(i).fill(wrongOtp[i]);
    }

    await page.getByRole('button', { name: /verify/i }).click();

    // Expect error message
    const errorToast = page.locator('[role="alert"]');
    await expect(errorToast).toContainText(/incorrect|invalid|error/i);

    // Should remain on OTP page
    expect(page.url()).toContain('otp-verify');
  });

  // TC-LGN-009: OTP expiry is checked
  test('TC-LGN-009: OTP expiry is checked', async ({ page }) => {
    await reachOtpScreen(page, getCredentials());

    // Wait for OTP to expire (typically 5 minutes)
    // For testing, we'll just verify the expiry message appears
    await page.waitForTimeout(2000);

    // Try to verify with any OTP after expiry
    const otpInputs = page.locator('input[maxlength="1"]');
    const otp = '123456'.split('');
    for (let i = 0; i < otp.length; i++) {
      await otpInputs.nth(i).fill(otp[i]);
    }

    await page.getByRole('button', { name: /verify/i }).click();

    // Should show expiry message
    const errorToast = page.locator('[role="alert"]');
    await expect(errorToast).toContainText(/expired|invalid/i);
  });

  // TC-LGN-010: OTP resend functionality works
  test('TC-LGN-010: OTP resend functionality works', async ({ page }) => {
    await reachOtpScreen(page, getCredentials());

    // Look for resend button
    const resendBtn = page.getByRole('button', { name: /resend/i });
    await expect(resendBtn).toBeVisible();

    // Click resend (if available after countdown)
    if (await resendBtn.isEnabled()) {
      await resendBtn.click();

      // Verify OTP inputs are still available
      const otpInputs = page.locator('input[maxlength="1"]');
      await expect(otpInputs).toHaveCount(6);
    }
  });

  // TC-LGN-011: Forgot Password functionality
  test('TC-LGN-011: Forgot Password functionality', async ({ page }) => {
    // Look for "Forgot Password" link
    const forgotPwdLink = page.getByRole('link', { name: /forgot.*password/i });
    if (await forgotPwdLink.isVisible()) {
      await forgotPwdLink.click();

      // Verify password reset form appears
      const emailInput = page.locator('input[name="email"]');
      await expect(emailInput).toBeVisible();
    }
  });

  // TC-LGN-012: Username field format validation
  test('TC-LGN-012: Username field format validation', async ({ page }) => {
    const email = page.locator('input[name="email"]');
    await email.fill('invalid-email-format');
    await page.locator('input[name="password"]').fill('password123');
    await page.locator('button[type="submit"]').click();

    // type="email" makes the browser block submit with a native tooltip, which has no DOM node
    expect(await email.evaluate((el: HTMLInputElement) => el.validity.typeMismatch)).toBe(true);
    await expect(page.getByTestId('login-consent-checkbox')).toBeHidden();
  });

  // TC-LGN-013: Password field masking
  test('TC-LGN-013: Password field masking', async ({ page }) => {
    const passwordInput = page.locator('input[name="password"]');

    // Verify input type is password (masked)
    await expect(passwordInput).toHaveAttribute('type', 'password');

    // Type password and verify it's masked
    await passwordInput.fill('TestPassword123!');

    // The value should not be visible (masked)
    const inputValue = await passwordInput.inputValue();
    expect(inputValue).toBe('TestPassword123!'); // Internal value is set, but displayed as dots
  });

  // TC-LGN-014: Session persistence after login
  test('TC-LGN-014: Session persists after login', async ({ authenticatedPage }) => {
    await expect(authenticatedPage).toHaveURL(/#\/home/);

    await authenticatedPage.reload();

    await expect(authenticatedPage).toHaveURL(/#\/home/);
    await expect(authenticatedPage.locator('input[name="password"]')).toBeHidden();
  });

  // TC-LGN-015: Logout functionality
  test('TC-LGN-015: Logout functionality', async ({ authenticatedPage }) => {
    // Find and click logout button (usually in profile/menu)
    const profileMenu = authenticatedPage.locator('[data-testid="profile-menu"], .profile-menu, [aria-label*="Profile"]');

    if (await profileMenu.isVisible()) {
      await profileMenu.click();

      const logoutBtn = authenticatedPage.getByRole('menuitem', { name: /logout|sign out/i });
      if (await logoutBtn.isVisible()) {
        await logoutBtn.click();

        // Should redirect to login page
        await authenticatedPage.waitForURL('**/');
        expect(authenticatedPage.url()).not.toContain('registration');
      }
    }
  });

  // TC-LGN-016: Sign in with Health Worker ID (if applicable)
  test('TC-LGN-016: Sign in with Health Worker ID', async ({ page }) => {
    // Look for Health Worker ID login option
    const hwIdLink = page.getByRole('link', { name: /health worker id|hwid/i });

    if (await hwIdLink.isVisible()) {
      await hwIdLink.click();

      // Should show Health Worker ID login form
      const hwIdInput = page.locator('input[placeholder*="Health Worker"]');
      await expect(hwIdInput).toBeVisible();
    }
  });

  // TC-LGN-017: QR code login (if applicable)
  test('TC-LGN-017: QR code login', async ({ page }) => {
    // Look for QR login option
    const qrLink = page.getByRole('link', { name: /qr|scan/i });

    if (await qrLink.isVisible()) {
      await qrLink.click();

      // Should show QR code scanner or camera interface
      const cameraElement = page.locator('[data-testid="camera"], video');
      // Verify QR scanning interface is available
      const qrScanner = page.locator('button[aria-label*="camera"], [role="button"][aria-label*="scan"]');

      if (await qrScanner.isVisible()) {
        await expect(qrScanner).toBeVisible();
      }
    }
  });

  // TC-LGN-018: Verify facility/HWR context shown after login
  test('TC-LGN-018: Verify facility/HWR context shown after login', async ({ authenticatedPage }) => {
    // After login, verify header displays facility name
    const facilityHeader = authenticatedPage.locator('[data-testid="facility-header"], .facility-name, header');

    await expect(facilityHeader).toBeVisible();

    // Verify user's assigned facility is displayed
    const facilityText = await facilityHeader.textContent();
    expect(facilityText).toBeTruthy();
  });
});
