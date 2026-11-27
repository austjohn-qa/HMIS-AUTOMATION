# HMIS-QA-AUTO

Playwright UI automation for the Tiberbu HMIS, run against UAT (`https://hmis-uat.tiberbu.health`).
Independent of the `hmis-lite` app repo.

## Setup

```bash
nvm use 22
npm install
npx playwright install chromium
cp .env.test.example .env.test   # then fill in credentials and the current default OTP
```

## Run

| Command | Runs |
|---|---|
| `npm run test:login` | Login |
| `npm run test:registration` | Emergency patient registration |
| `npm run test:triage` | Triage |
| `npm run test:consultation` | Consultation (registers + triages its own patient) |
| `npm run test:core` | Registration → Triage → Consultation |
| `npm run test:ui` | Interactive UI mode |
| `npm run report` | Open the last HTML report |

Add `-- -g "TC-TRG-006"` to run a single test, or `-- --headed` to watch the browser.

## How it works

- **One login per run.** The first worker logs in (password + consent + OTP) and saves the session to
  `tests/support/.auth/uat-session.json`; later workers and runs reuse it until it is ~5 h old.
- **OTP rate limit.** If UAT answers "Too many OTP requests", the test user's phone is rotated to a
  number from `OTP_PHONE_POOL` (the OTP stays the default one).
- **One worker.** All suites share one UAT account, so `workers: 1`.
- **Clean-up.** Each suite closes the visits of the synthetic patients it created (`Qa… Auto…`).

## Settings (`.env.test`)

`TEST_USERNAME`, `TEST_PASSWORD`, `TEST_OTP`, `BASE_URL`, `API_URL`, `OTP_PHONE_POOL`, `TRIAGE_UNIT` (default OPD),
`CONSULT_UNIT` (default OPD), and optional test data: `LAB_TEST`, `RADIOLOGY_TEST`, `DRUG`, `DIAGNOSIS`,
`DIAGNOSIS_PICK`, `HWR_ID`.
