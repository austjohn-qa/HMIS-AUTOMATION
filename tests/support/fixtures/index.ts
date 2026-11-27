import { test as base, mergeTests, expect } from '@playwright/test';
import { test as authFixture } from './auth-fixture';
import { test as apiFixture } from './api-fixture';
import { test as networkFixture } from './network-fixture';

export const test = mergeTests(base, authFixture, apiFixture, networkFixture);

export { expect };
