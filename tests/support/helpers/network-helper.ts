import { Page, Response } from '@playwright/test';

export type ApiError = {
  status: number;
  url: string;
  body: string;
  timestamp: number;
};

export function trackApiErrors(page: Page): { getErrors: () => ApiError[] } {
  const errors: ApiError[] = [];

  page.on('response', async (resp: Response) => {
    if (resp.url().includes('/api/') && resp.status() >= 400) {
      const body = await resp.text().catch(() => '');
      errors.push({
        status: resp.status(),
        url: resp.url(),
        body: body.substring(0, 500),
        timestamp: Date.now()
      });
    }
  });

  return { getErrors: () => [...errors] };
}

export async function waitForApiResponse(
  page: Page,
  urlPattern: string | RegExp,
  options: { timeout?: number; status?: number } = {}
): Promise<Response> {
  const { timeout = 15_000, status } = options;
  const response = await page.waitForResponse(
    (resp) => {
      const matchesUrl =
        typeof urlPattern === 'string'
          ? resp.url().includes(urlPattern)
          : urlPattern.test(resp.url());
      const matchesStatus = status ? resp.status() === status : true;
      return matchesUrl && matchesStatus;
    },
    { timeout }
  );
  return response;
}

export async function interceptFrappeMethod(
  page: Page,
  methodPath: string,
  mockResponse: unknown,
  status = 200
): Promise<void> {
  await page.route(`**/api/method/${methodPath}`, (route) => {
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({ message: mockResponse })
    });
  });
}
