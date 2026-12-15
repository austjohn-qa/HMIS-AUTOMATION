// Outpatient regression: registration, triage, consultation with a lab test, a procedure that needs no
// pre-auth and a prescription, then lab, procedure, pharmacy, billing and the claim.
import { test, expect } from '../../support/fixtures';
import { journeyOptions } from '../../support/journey-options';
import { Backend } from '../../support/helpers/backend';
import { closeDraftBills, draftPomsfClaimFromBill } from '../../support/helpers/billing';
import { attachClaimDocuments, claimResult, openClaim, submitClaim } from '../../support/helpers/claims';
import { addDiagnosis, prescribe, signOff, startConsultation } from '../../support/helpers/clinical';
import { triageToClinician, type ConsultationTarget } from '../../support/helpers/journey-helper';
import { completeProcedure, orderLabTest, orderProcedure } from '../../support/helpers/orders';
import { dispensePrescription } from '../../support/helpers/pharmacy';
import { registerForJourney, type JourneyPatient } from '../../support/helpers/registration';

const options = journeyOptions();
const LAB_TEST = process.env.LAB_TEST || 'Blood Slide for malaria';
const PROCEDURE = process.env.PROCEDURE || 'Wound Dressing';

async function withBackend<T>(run: (backend: Backend) => Promise<T>): Promise<T> {
  const backend = await Backend.open();
  try {
    return await run(backend);
  } finally {
    await backend.close();
  }
}

test.describe(`Outpatient regression: ${options.payer} / ${options.unit}`, () => {
  test.describe.configure({ mode: 'serial', timeout: 420_000 });

  let patient: JourneyPatient;
  let target: ConsultationTarget;

  // RESUME_PID=<CR> RESUME_FROM=<step> restarts at a later step with an existing patient.
  const from = Number(process.env.RESUME_FROM || 1);
  test.beforeEach(({}, info) => {
    const step = Number(info.title.split(' ')[0]);
    test.skip(step < from, 'already done in an earlier run');
    if (from > 1) patient ??= { crId: process.env.RESUME_PID!, firstName: '', lastName: '', payer: options.payer };
  });

  test('1 register and send to triage', async ({ authenticatedPage: page }) => {
    patient = await registerForJourney(page, options);
    console.log('PATIENT', patient.crId, patient.firstName, patient.lastName);
    test.info().annotations.push({ type: 'patient', description: `${patient.crId} ${patient.firstName} ${patient.lastName}` });
  });

  test('2 triage and assign a clinician', async ({ authenticatedPage: page }) => {
    target = await triageToClinician(page, patient);
  });

  test('3 consultation: diagnosis, lab, procedure, prescription, sign off', async ({ authenticatedPage: page }) => {
    await startConsultation(page, patient, target);
    await addDiagnosis(page);
    await orderLabTest(page, LAB_TEST);
    await orderProcedure(page, PROCEDURE);
    await prescribe(page);
    // Sign off (also behind "Send to lab and procedures") is what releases the orders.
    await signOff(page);
  });

  test('4 lab result posted', async ({ authenticatedPage: page }) => {
    const tests = () => withBackend((b) => b.list('Lab Test', [['patient', '=', patient.crId]], ['name', 'status', 'docstatus', 'owner']));
    let rows = await tests();
    for (const end = Date.now() + 240_000; !rows.some((r) => r.docstatus === 1) && Date.now() < end; rows = await tests()) {
      await page.waitForTimeout(15_000);
    }
    console.log('LAB', JSON.stringify(rows));
    expect(rows.length, 'no Lab Test was created from the order').toBeGreaterThan(0);
    expect(rows.some((r) => r.docstatus === 1), `lab result not posted: ${JSON.stringify(rows)}`).toBeTruthy();
  });

  test('5 procedure completed', async ({ authenticatedPage: page }) => {
    const procedures = () => withBackend((b) => b.list('Clinical Procedure', [['patient', '=', patient.crId]], ['name', 'status']));
    const [procedure] = await procedures();
    expect(procedure, 'no Clinical Procedure was created from the order').toBeTruthy();
    await completeProcedure(page, patient.crId, procedure.name);
    const [after] = await procedures();
    console.log('PROCEDURE', JSON.stringify(after));
    expect(after.status).toBe('Completed');
  });

  test('6 pharmacy: match, bill and dispense', async ({ authenticatedPage: page }) => {
    await dispensePrescription(page, patient.crId);
  });

  test('7 close the patient bill', async ({ authenticatedPage: page }) => {
    expect(await closeDraftBills(page, patient.crId)).toBeGreaterThan(0);
  });

  test('8 draft and post the claim', async ({ authenticatedPage: page }) => {
    const draft = await draftPomsfClaimFromBill(page, patient.crId);
    console.log('DRAFT', draft);
    await openClaim(page, draft, patient.crId);
    await attachClaimDocuments(page, patient.crId);
    await submitClaim(page);
  });

  test('9 claim reaches SHA with the billed amount', async ({ authenticatedPage: page }) => {
    const bills = await withBackend((b) => b.list('Patient Bill', [['patient', '=', patient.crId]], ['name', 'total', 'status']));
    const billed = Math.round(bills.reduce((sum, b) => sum + Number(b.total), 0) * 100) / 100;
    const result = await claimResult(page, patient.crId);
    console.log('CLAIM', JSON.stringify({ billed, bills, ...result }));
    test.info().annotations.push({ type: 'claim', description: `${result.name}: ${result.status}. Billed ${billed}, sent to SHA ${result.sentAmount}, saved on record ${result.recordAmount}. ${result.error}` });
    expect.soft(result.sentAmount, 'amount sent to SHA').toBe(billed);
    expect.soft(result.recordAmount, 'amount saved on the claim record').toBe(billed);
    expect.soft(result.status, `claim status ${result.error}`).toBe('received');
  });
});
