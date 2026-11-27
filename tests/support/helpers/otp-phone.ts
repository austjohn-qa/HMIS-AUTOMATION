import { request } from '@playwright/test';
import type { Credentials } from '../credentials';

// UAT rate-limits OTP requests per phone number, so moving the test user to a spare number
// lifts the block. The OTP itself stays the static default.
export async function rotateOtpPhone(credentials: Credentials): Promise<string> {
  const apiUrl = process.env.API_URL;
  const pool = (process.env.OTP_PHONE_POOL || '').split(',').map((n) => n.trim()).filter(Boolean);
  if (!apiUrl || pool.length === 0) {
    throw new Error('OTP rate limit hit and no API_URL/OTP_PHONE_POOL in .env.test to rotate the phone number');
  }

  const api = await request.newContext({ baseURL: apiUrl, ignoreHTTPSErrors: true });
  try {
    const login = await api.post('/api/method/login', { form: { usr: credentials.username, pwd: credentials.password } });
    if (!login.ok()) throw new Error(`backend login failed: ${login.status()}`);

    const userPath = `/api/resource/User/${encodeURIComponent(credentials.username)}`;
    const current: string | undefined = (await (await api.get(userPath)).json())?.data?.phone;
    const next = pool[(pool.indexOf(current ?? '') + 1) % pool.length];

    const update = await api.put(userPath, { data: { phone: next } });
    if (!update.ok()) throw new Error(`could not update User.phone: ${update.status()} ${await update.text()}`);
    return next;
  } finally {
    await api.dispose();
  }
}
