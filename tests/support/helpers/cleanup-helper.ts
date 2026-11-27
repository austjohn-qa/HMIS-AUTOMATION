import { request } from '@playwright/test';
import { getCredentials } from '../credentials';
import type { TestPatient } from './patient-helper';

const TERMINAL = ['Visit Terminated', 'Completed', 'Signed Off', 'Visit Completed'];

// Closes any open queue entries for a synthetic test patient (same API as "Close Visit"), so leftover
// test patients don't pile up ahead of the next run and force queue overrides.
export async function closeTestPatientVisits(patient: TestPatient): Promise<void> {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) return;
  const { username, password } = getCredentials();
  const api = await request.newContext({ baseURL: apiUrl, ignoreHTTPSErrors: true });
  try {
    await api.post('/api/method/login', { form: { usr: username, pwd: password } });
    const res = await api.get('/api/resource/Queue State', {
      params: {
        fields: JSON.stringify(['name', 'status']),
        filters: JSON.stringify([['patient_name', 'like', `${patient.firstName} ${patient.lastName}`], ['owner', '=', username]]),
        limit_page_length: '50'
      }
    });
    const entries: { name: string; status: string }[] = (await res.json())?.data ?? [];
    for (const { name } of entries.filter((e) => !TERMINAL.includes(e.status))) {
      await api.post('/api/method/hmis.hmis.clinical.queue_management.queue_logistics.transition_to_visit_terminated', {
        data: { queue_state_name: name, reason: 'Automated E2E test cleanup' }
      });
    }
  } finally {
    await api.dispose();
  }
}
