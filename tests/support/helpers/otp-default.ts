import { request } from '@playwright/test';
import type { Credentials } from '../credentials';

// UAT's default OTP rotates, so read today's value from the backend (read-only) and only fall back
// to TEST_OTP when the account isn't allowed to read it.
export async function currentOtp(credentials: Credentials): Promise<string> {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) return credentials.otp;

  const api = await request.newContext({ baseURL: apiUrl, ignoreHTTPSErrors: true, timeout: 60_000 });
  try {
    await api.post('/api/method/login', { form: { usr: credentials.username, pwd: credentials.password } });
    const res = await api.get('/api/method/hmis.hmis.utilities.site_config.get_default_otp');
    const value = res.ok() ? String((await res.json())?.message ?? '') : '';
    return /^\d{6}$/.test(value) ? value : credentials.otp;
  } finally {
    await api.dispose();
  }
}
