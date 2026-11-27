import { test as base, APIRequestContext } from '@playwright/test';
import { frappeApiRequest, FrappeApiParams } from '../helpers/api-helper';

type ApiFixture = {
  frappeApi: (params: Omit<FrappeApiParams, 'request'>) => ReturnType<typeof frappeApiRequest>;
};

export const test = base.extend<ApiFixture>({
  frappeApi: async ({ request }, use) => {
    await use((params) => frappeApiRequest({ request, ...params }));
  }
});
