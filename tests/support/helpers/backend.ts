import { request, type APIRequestContext } from '@playwright/test';
import { getCredentials } from '../credentials';

// A logged-in backend client, used to check what the UI actually saved. Journeys only read through it.
export class Backend {
  private constructor(private api: APIRequestContext) {}

  static async open(): Promise<Backend> {
    const baseURL = process.env.API_URL;
    if (!baseURL) throw new Error('Set API_URL in .env.test');
    const { username, password } = getCredentials();
    const api = await request.newContext({ baseURL, ignoreHTTPSErrors: true, timeout: 60_000 });
    const res = await api.post('/api/method/login', { form: { usr: username, pwd: password } });
    if (!res.ok()) throw new Error(`backend login failed: ${res.status()}`);
    return new Backend(api);
  }

  async list<T = Record<string, any>>(doctype: string, filters: unknown[], fields: string[], limit = 20): Promise<T[]> {
    const res = await this.api.get(`/api/resource/${encodeURIComponent(doctype)}`, {
      params: { filters: JSON.stringify(filters), fields: JSON.stringify(fields), limit_page_length: String(limit), order_by: 'creation desc' }
    });
    if (!res.ok()) throw new Error(`list ${doctype}: ${res.status()} ${(await res.text()).slice(0, 200)}`);
    return (await res.json()).data;
  }

  async doc<T = Record<string, any>>(doctype: string, name: string): Promise<T> {
    const res = await this.api.get(`/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(name)}`);
    if (!res.ok()) throw new Error(`get ${doctype} ${name}: ${res.status()}`);
    return (await res.json()).data;
  }

  async close(): Promise<void> {
    await this.api.dispose();
  }
}
