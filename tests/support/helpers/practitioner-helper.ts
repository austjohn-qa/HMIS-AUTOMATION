import { request } from '@playwright/test';
import { getCredentials } from '../credentials';

// The ID Sign Off validates against the logged-in user's own Healthcare Practitioner record.
// (The app header can show a different practitioner's HWR ID, so don't read it from there.)
export async function getOwnHwrId(): Promise<string> {
  if (process.env.HWR_ID) return process.env.HWR_ID;
  const apiUrl = process.env.API_URL;
  if (!apiUrl) throw new Error('Set API_URL (or HWR_ID) in .env.test');

  const { username, password } = getCredentials();
  const api = await request.newContext({ baseURL: apiUrl, ignoreHTTPSErrors: true, timeout: 60_000 });
  try {
    await api.post('/api/method/login', { form: { usr: username, pwd: password } });
    const res = await api.get('/api/resource/Healthcare Practitioner', {
      params: { fields: JSON.stringify(['name', 'custom_hwr_id']), filters: JSON.stringify([['user_id', '=', username]]) }
    });
    const prac = (await res.json())?.data?.[0];
    if (!prac) throw new Error(`no Healthcare Practitioner linked to ${username}`);
    return prac.custom_hwr_id || prac.name;
  } finally {
    await api.dispose();
  }
}
