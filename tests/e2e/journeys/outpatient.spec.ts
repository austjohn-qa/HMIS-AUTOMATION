// Outpatient journey for whichever payer and service unit were chosen (see README, "Choosing a journey").
// The steps share one patient, so later stages (dispense, bill, claim) can be added after the last test.
import { test, expect } from '../../support/fixtures';
import { journeyOptions } from '../../support/journey-options';
import { addDiagnosis, prescribe, signOff, startConsultation } from '../../support/helpers/clinical';
import { triageToClinician, type ConsultationTarget } from '../../support/helpers/journey-helper';
import { registerForJourney, type JourneyPatient } from '../../support/helpers/registration';
import { Backend } from '../../support/helpers/backend';
import { closeDraftBills, draftPomsfClaimFromBill } from '../../support/helpers/billing';
import { attachClaimDocuments, claimResult, openClaim, submitClaim } from '../../support/helpers/claims';
import { dispensePrescription } from '../../support/helpers/pharmacy';

const options = journeyOptions();

test.describe(`Outpatient journey: ${options.payer} / ${options.unit}`, () => {
  test.describe.configure({ mode: 'serial', timeout: 360_000 });

  let patient: JourneyPatient;
  let target: ConsultationTarget;

  test('register and send to triage', async ({ authenticatedPage: page }) => {
    patient = await registerForJourney(page, options);
    test.info().annotations.push({ type: 'patient', description: `${patient.crId} ${patient.firstName} ${patient.lastName}` });
    expect(patient.crId).toBeTruthy();
  });

  test('triage and assign a clinician', async ({ authenticatedPage: page }) => {
    target = await triageToClinician(page, patient);
    test.info().annotations.push({ type: 'routed to', description: `${target.clinic} / ${target.room}` });
  });

  test('consultation: diagnosis, prescription, sign off', async ({ authenticatedPage: page }) => {
    await startConsultation(page, patient, target);
    await addDiagnosis(page);
    await prescribe(page);
    await signOff(page);
  });

  test('pharmacy: match, bill and dispense', async ({ authenticatedPage: page }) => {
    await dispensePrescription(page, patient.crId);
  });

  test('close the patient bill', async ({ authenticatedPage: page }) => {
    expect(await closeDraftBills(page, patient.crId)).toBeGreaterThan(0);
  });

  test('draft and post the claim', async ({ authenticatedPage: page }) => {
    // Only POMSF drafts an outpatient claim from the bill; a Level 5 facility drafts none for SHIF consultations.
    test.skip(options.payer !== 'POMSF', `no outpatient claim step for ${options.payer} yet`);
    const draft = await draftPomsfClaimFromBill(page, patient.crId);
    await openClaim(page, draft, patient.crId);
    await attachClaimDocuments(page, patient.crId);
    await submitClaim(page);
  });

  test('claim reaches SHA with the billed amount', async ({ authenticatedPage: page }) => {
    test.skip(options.payer !== 'POMSF', `no outpatient claim step for ${options.payer} yet`);
    const backend = await Backend.open();
    const bills = await backend.list('Patient Bill', [['patient', '=', patient.crId]], ['total']);
    await backend.close();
    const billed = Math.round(bills.reduce((sum, b) => sum + Number(b.total), 0) * 100) / 100;

    const result = await claimResult(page, patient.crId);
    test.info().annotations.push({ type: 'claim', description: `${result.name} ${result.status}: billed ${billed}, record ${result.recordAmount}, sent ${result.sentAmount}` });
    expect.soft(result.sentAmount, 'amount sent to SHA').toBe(billed);
    expect.soft(result.recordAmount, 'amount saved on the claim record').toBe(billed);
    expect.soft(result.status, `claim status ${result.error}`).toBe('received');
  });
});
