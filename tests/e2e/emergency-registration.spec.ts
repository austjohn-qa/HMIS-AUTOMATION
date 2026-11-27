import { test, expect } from '../support/fixtures';
import { closeTestPatientVisits } from '../support/helpers/cleanup-helper';
import { openRoute } from '../support/helpers/nav-helper';
import type { Page } from '@playwright/test';
import {
  TRIAGE_UNIT,
  registerEmergencyPatient,
  searchTriageQueue,
  sendToTriage
} from '../support/helpers/patient-helper';

const BASE_URL = process.env.BASE_URL || 'https://hmis-uat.tiberbu.health';

function form(page: Page) {
  return {
    firstName: page.locator('#first-name'),
    middleName: page.locator('#middle-name'),
    lastName: page.locator('#last-name'),
    sex: page.locator('#gender'),
    nationalId: page.locator('#id-no'),
    phone: page.locator('#phone-number'),
    dob: page.locator('#dob'),
    ageCategory: page.locator('#age-category'),
    birthCert: page.locator('#birth-cert-no'),
    submit: page.getByTestId('register-submit-btn')
  };
}

test.describe('2. PATIENT REGISTRATION — EMERGENCY (MANUAL)', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    // The page is shared across tests; a same-route hash navigation keeps the old form state, so reload.
    await openRoute(page, '/manual-registration');
    await expect(form(page).firstName).toBeVisible();
    await expect(form(page).firstName).toHaveValue('');
  });

  test('TC-REG-031: Navigate to Emergency Registration', async ({ authenticatedPage: page }) => {
    await openRoute(page, '/registration');
    await page.getByRole('link', { name: 'Emergency Registration' }).click();

    await expect(page).toHaveURL(/#\/manual-registration/);
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Manual Registration');
    await expect(page.getByText('Patient Registration', { exact: true })).toBeVisible();
  });

  test('TC-REG-032: Manual registration form fields', async ({ authenticatedPage: page }) => {
    const f = form(page);
    for (const field of [f.firstName, f.middleName, f.lastName, f.sex, f.nationalId, f.phone, f.dob, f.ageCategory, f.birthCert]) {
      await expect(field).toBeVisible();
    }
    await expect(page.locator('label[for="first-name"] .text-red-500')).toHaveText('*');
    await expect(page.locator('label[for="gender"] .text-red-500')).toHaveText('*');
    await expect(f.sex.locator('option')).toHaveText(['Select Sex', 'Male', 'Female']);
    await expect(f.submit).toHaveText('Register');
  });

  test('TC-REG-033: Emergency disclaimer visible', async ({ authenticatedPage: page }) => {
    const disclaimer = page.getByText('Emergency Case Disclaimer:');
    await expect(disclaimer).toBeVisible();
    await expect(disclaimer.locator('..')).toContainText('immediate medical attention');
  });

  test('TC-REG-034 + TC-REG-028: Register emergency patient, assign triage unit, appears in triage queue', async ({ authenticatedPage: page }) => {
    test.info().annotations.push({ type: 'triage unit', description: TRIAGE_UNIT });

    const patient = await test.step('register patient', () => registerEmergencyPatient(page));
    test.info().annotations.push({ type: 'patient', description: `${patient.firstName} ${patient.lastName}` });
    await test.step('send to triage with a service unit', () => sendToTriage(page));
    await test.step('patient appears in triage queue', () => searchTriageQueue(page, patient));
    await closeTestPatientVisits(patient);
  });

  test('TC-REG-035: Manual registration — missing required field', async ({ authenticatedPage: page }) => {
    const f = form(page);
    await f.lastName.fill('Tester');
    await f.sex.selectOption('male');
    await f.submit.click();

    await expect(page.getByText('First Name is required.')).toBeVisible();
    await expect(f.firstName).toHaveClass(/border-red-500/);
    await expect(page).toHaveURL(/#\/manual-registration/);
  });

  test('TC-REG-036: Manual registration — all required fields missing', async ({ authenticatedPage: page }) => {
    await form(page).submit.click();

    await expect(page.getByText('First Name is required.')).toBeVisible();
    await expect(page.getByText('Sex is required.')).toBeVisible();
    await expect(page.locator('.el-notification').filter({ hasText: 'Please resolve validation errors' })).toBeVisible();
    await expect(page).toHaveURL(/#\/manual-registration/);
  });

  test('TC-REG-036b: Name fields reject non-letter characters', async ({ authenticatedPage: page }) => {
    await form(page).firstName.fill('John3');

    await expect(page.getByText('This field only allows letters.')).toBeVisible();
  });

  test('TC-REG-037: Navigate back from Manual Registration', async ({ authenticatedPage: page }) => {
    await openRoute(page, '/registration');
    await page.getByRole('link', { name: 'Emergency Registration' }).click();
    await expect(page).toHaveURL(/#\/manual-registration/);

    await page.getByRole('button', { name: 'Go back' }).click();

    await expect(page).toHaveURL(/#\/registration/);
    await expect(page.getByRole('link', { name: 'Emergency Registration' })).toBeVisible();
  });
});
