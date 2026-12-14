#!/usr/bin/env node
// Runs a patient journey with a chosen payer and service unit.
//   npm run journey                                   (defaults)
//   npm run journey -- --payer SHIF --unit Oncology
//   npm run journey -- --payer PRIVATE --insurer "Jubilee Health Insurance" --headed
import { spawnSync } from 'node:child_process';

const PAYERS = ['CASH', 'POMSF', 'SHIF', 'UHC', 'SMART', 'PRIVATE', 'EMERGENCY'];
const args = process.argv.slice(2);
const env = { ...process.env };
const passThrough = [];

for (let i = 0; i < args.length; i++) {
  const [flag, inline] = args[i].split('=');
  const value = () => {
    const v = inline ?? args[++i];
    if (!v || v.startsWith('--')) {
      console.error(`${flag} needs a value`);
      process.exit(2);
    }
    return v;
  };
  if (flag === '--payer') env.PAYER = String(value()).toUpperCase();
  else if (flag === '--unit') env.SERVICE_UNIT = value();
  else if (flag === '--insurer') env.INSURER = value();
  else if (flag === '--help') {
    console.log(`Options:\n  --payer    ${PAYERS.join(' | ')}   (default POMSF)\n  --unit     service unit as named in the app   (default OPD)\n  --insurer  scheme for PRIVATE\n  Other flags go to Playwright, e.g. --headed`);
    process.exit(0);
  } else passThrough.push(args[i]);
}
if (env.PAYER && !PAYERS.includes(env.PAYER)) {
  console.error(`Unknown payer "${env.PAYER}". Choose one of: ${PAYERS.join(', ')}`);
  process.exit(2);
}
// The existing triage and consultation helpers read these two.
if (env.SERVICE_UNIT) {
  env.TRIAGE_UNIT = env.SERVICE_UNIT;
  env.CONSULT_UNIT = env.SERVICE_UNIT;
}

console.log(`Journey: payer=${env.PAYER || 'POMSF (default)'}  service unit=${env.SERVICE_UNIT || 'OPD (default)'}`);
const run = spawnSync('npx', ['playwright', 'test', 'tests/e2e/journeys/outpatient.spec.ts', ...passThrough], { stdio: 'inherit', env });
process.exit(run.status ?? 1);
