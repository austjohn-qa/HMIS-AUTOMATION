import { test as base, Page, Route } from '@playwright/test';

type InterceptedRoute = {
  method: string;
  url: string;
  response: unknown;
};

type NetworkFixture = {
  interceptApi: (
    method: string,
    urlPattern: string,
    response: unknown,
    status?: number
  ) => Promise<void>;
  captureApiErrors: () => { errors: Array<{ status: number; url: string; body: string }> };
};

export const test = base.extend<NetworkFixture>({
  interceptApi: async ({ page }, use) => {
    const intercepted: InterceptedRoute[] = [];

    const interceptApi = async (
      method: string,
      urlPattern: string,
      response: unknown,
      status = 200
    ) => {
      await page.route(urlPattern, (route: Route) => {
        if (route.request().method() === method) {
          route.fulfill({
            status,
            contentType: 'application/json',
            body: JSON.stringify(response)
          });
        } else {
          route.continue();
        }
      });
      intercepted.push({ method, url: urlPattern, response });
    };

    await use(interceptApi);
  },

  captureApiErrors: async ({ page }, use) => {
    const errors: Array<{ status: number; url: string; body: string }> = [];

    page.on('response', async (resp) => {
      if (resp.url().includes('/api/') && resp.status() >= 400) {
        const body = await resp.text().catch(() => '');
        errors.push({
          status: resp.status(),
          url: resp.url(),
          body: body.substring(0, 500)
        });
      }
    });

    await use(() => ({ errors }));
  }
});
