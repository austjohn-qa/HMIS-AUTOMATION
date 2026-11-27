export type Credentials = { username: string; password: string; otp: string };

export function getCredentials(): Credentials {
  const { TEST_USERNAME, TEST_PASSWORD, TEST_OTP } = process.env;
  if (!TEST_USERNAME || !TEST_PASSWORD || !TEST_OTP) {
    throw new Error('Set TEST_USERNAME, TEST_PASSWORD and TEST_OTP in .env.test (see .env.test.example)');
  }
  return { username: TEST_USERNAME, password: TEST_PASSWORD, otp: TEST_OTP };
}
