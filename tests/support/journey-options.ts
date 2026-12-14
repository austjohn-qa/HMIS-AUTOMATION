// What a journey run uses, chosen with `npm run journey -- --payer SHIF --unit Oncology` (or the
// PAYER / SERVICE_UNIT environment variables). Anything not chosen falls back to the defaults below.

export const PAYERS = ['CASH', 'POMSF', 'SHIF', 'UHC', 'SMART', 'PRIVATE', 'EMERGENCY'] as const;
export type Payer = (typeof PAYERS)[number];

export const DEFAULT_PAYER: Payer = 'POMSF';
export const DEFAULT_UNIT = 'OPD';

export type JourneyOptions = {
  payer: Payer;
  /** Triage unit and consultation clinic, as named in the app. */
  unit: string;
  /** For PRIVATE: the scheme under "Other Insurance". */
  insurer: string;
};

export function journeyOptions(): JourneyOptions {
  const payer = (process.env.PAYER || DEFAULT_PAYER).toUpperCase() as Payer;
  if (!PAYERS.includes(payer)) throw new Error(`Unknown PAYER "${process.env.PAYER}". Choose one of: ${PAYERS.join(', ')}`);
  return {
    payer,
    unit: process.env.SERVICE_UNIT || process.env.TRIAGE_UNIT || DEFAULT_UNIT,
    insurer: process.env.INSURER || 'Jubilee Health Insurance'
  };
}
