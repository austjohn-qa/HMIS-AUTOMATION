import { expect, type Locator, type Page } from '@playwright/test';
import { openRoute } from './nav-helper';
import { currentRoomLoaded, selectFirstEnabledOption } from './queue-helper';

export async function openConsultationQueue(page: Page, clinic: string): Promise<void> {
  // The queue sometimes comes up in the old table layout (different search box, no room columns), so
  // reload until the room columns are there.
  await expect(async () => {
    await openRoute(page, '/consultation');
    const unitSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Service Unit/Clinic' }) });
    const columns = page.getByPlaceholder('Search patient', { exact: true });
    await expect(columns, 'consultation queue shows the old table layout').toBeVisible({ timeout: 12_000 });
    const option = unitSelect.locator('option').filter({ hasText: new RegExp(`^\\s*${clinic}\\b`) });
    await expect(option, `no "${clinic}" in the consultation unit switcher`).toHaveCount(1, { timeout: 20_000 });
    // Picking a unit re-asks the backend for the current room; wait so check-in state is real.
    const loaded = currentRoomLoaded(page);
    await unitSelect.selectOption((await option.getAttribute('value'))!);
    await loaded;
  }).toPass({ timeout: 150_000 });
}

// Order sections are collapsible cards; the innermost div holding both the heading and the search box.
export function orderSection(page: Page, heading: string, searchPlaceholder: string): Locator {
  return page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: heading }) })
    .filter({ has: page.getByPlaceholder(searchPlaceholder) })
    .last();
}

// DoctypeSearch: type, then click the first result row matching the term. The dropdown is teleported
// to <body> (so ancestors can't clip it), so rows are looked up page-wide; each row is a pointer-cursor div.
export async function pickSearchResult(scope: Locator, placeholder: string, term: string): Promise<string> {
  await scope.getByPlaceholder(placeholder).fill(term);
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const row = scope.page().locator('body > div div[style*="cursor: pointer"]').filter({ hasText: pattern }).first();
  await expect(row, `no search results for "${term}"`).toBeVisible({ timeout: 15_000 });
  // The mousedown handler that selects the option sits on the row's text element, not the row itself.
  const option = row.getByText(pattern).first();
  const label = (await option.textContent())?.trim() ?? term;
  await option.click();
  await expect(row).toBeHidden();
  return label;
}

// Picks the first enabled option matching `preferred`, else the first enabled option.
export async function selectPreferredOption(select: Locator, preferred: RegExp): Promise<string> {
  const match = select.locator('option:not([disabled])').filter({ hasText: preferred }).first();
  if (await match.count()) {
    const label = (await match.textContent())!.trim();
    await select.selectOption({ label });
    return label;
  }
  return selectFirstEnabledOption(select);
}

export const consultationReady = (page: Page) => page.getByRole('button', { name: 'Sign Off' }).first();
