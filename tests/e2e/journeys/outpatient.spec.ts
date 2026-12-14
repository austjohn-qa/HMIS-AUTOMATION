// Outpatient journey for whichever payer and service unit were chosen (see README, "Choosing a journey").
// The steps share one patient, so later stages (dispense, bill, claim) can be added after the last test.
import { test, expect } from '../../support/fixtures';
import { journeyOptions } from '../../support/journey-options';
import { addDiagnosis, prescribe, signOff, startConsultation } from '../../support/helpers/clinical';
import { triageToClinician, type ConsultationTarget } from '../../support/helpers/journey-helper';
import { registerForJourney, type JourneyPatient } from '../../support/helpers/registration';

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
});
