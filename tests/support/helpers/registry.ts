import ExcelJS from 'exceljs';
import { Backend } from './backend';

export type RegistryPatient = { crId: string; nationalId: string; name: string };

// Test patients come from the Client Registry spreadsheet. Civil servants (a job group is filled in)
// carry POMSF cover. A random starting point keeps parallel testers from grabbing the same rows, and
// anything that already has a record in HMIS is skipped so old orders and admissions can't interfere.
export async function freshCandidates(civilServantWanted: boolean, count = 8): Promise<RegistryPatient[]> {
  const file = process.env.REGISTRY_XLSX;
  if (!file) throw new Error('Set REGISTRY_XLSX in .env.test to the Client Registry spreadsheet');

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, { worksheets: 'emit', sharedStrings: 'cache' });
  const rows: RegistryPatient[] = [];
  let col: Record<string, number> = {};
  for await (const sheet of reader) {
    for await (const row of sheet) {
      const values = row.values as unknown[];
      const get = (name: string) => String(values[col[name]] ?? '').trim();
      if (row.number === 1) {
        values.forEach((v, i) => (col[String(v)] = i));
        continue;
      }
      const civilServant = get('JOB_GROUP') !== '';
      if (get('IDENTIFICATION_TYPE') !== 'National ID' || !/^(1|true|yes)$/i.test(get('IS_PRINCIPAL'))) continue;
      if (!/^(1|true|yes)$/i.test(get('IS_ALIVE')) || civilServantWanted !== civilServant) continue;
      // UAT ages are dated 2026; keep adults so triage and prescribing use adult rules.
      if (get('DATE_OF_BIRTH') > '2000-01-01' || get('DATE_OF_BIRTH') < '1950-01-01') continue;
      const name = [get('FIRST_NAME'), get('MIDDLE_NAME'), get('LAST_NAME')].filter(Boolean).join(' ');
      rows.push({ crId: get('CR_ID'), nationalId: get('IDENTIFICATION_NUMBER'), name });
    }
    break;
  }

  const backend = await Backend.open();
  try {
    const picked: RegistryPatient[] = [];
    let start = Math.floor(Math.random() * Math.max(1, rows.length - 200));
    while (picked.length < count && start < rows.length) {
      const batch = rows.slice(start, start + 40);
      const used = new Set((await backend.list('Patient', [['name', 'in', batch.map((p) => p.crId)]], ['name'], 50)).map((p) => p.name));
      picked.push(...batch.filter((p) => !used.has(p.crId)));
      start += 40;
    }
    return picked.slice(0, count);
  } finally {
    await backend.close();
  }
}
