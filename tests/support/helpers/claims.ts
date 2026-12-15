import { expect, type Page } from '@playwright/test';
import { Backend } from './backend';
import { testPdf } from './documents';
import { openRoute, waitForApiQuiet } from './nav-helper';

export async function openClaim(page: Page, draft: string, crId: string): Promise<void> {
  await openRoute(page, `/claims-file-upload/${draft}?patient=${crId}`);
  await expect(page.getByRole('button', { name: 'Submit Claim' }).first()).toBeVisible({ timeout: 30_000 });
  await waitForApiQuiet(page, 2_000, 25_000);
}

// Uploads the claim form and attaches every system document (invoice, summaries) the claim asks for.
export async function attachClaimDocuments(page: Page, crId: string): Promise<void> {
  // A resumed draft may already have its claim form, in which case there is no upload link.
  const upload = page.getByText('· Click to upload').first();
  if (await upload.isVisible()) {
    const chooser = page.waitForEvent('filechooser');
    await upload.click();
    await (await chooser).setFiles(testPdf('Claim Form', crId));
    await expect(page.getByText('Uploaded: Claim Form').first()).toBeVisible({ timeout: 40_000 });
  }

  const submit = page.getByRole('button', { name: 'Submit Claim' }).first();
  // A required document that isn't attached yet shows as "Available" on its pill, and the pill attaches it.
  // Attaching syncs the file to S3, which can be slow or fail; a failed one is retried from its red pill.
  await expect(page.getByRole('button', { name: 'Attach', exact: true }).or(page.getByText('· Available')).first())
    .toBeVisible({ timeout: 30_000 }).catch(() => {});
  await expect(async () => {
    const failed = page.getByText('S3 sync failed — retry').first();
    if (await failed.isVisible()) await failed.click();
    const unattached = page.getByText('· Available').first();
    if (await unattached.isVisible()) await unattached.click();
    await expect(submit).toBeEnabled({ timeout: 15_000 });
  }, 'a required claim document is missing or never synced to S3').toPass({ timeout: 150_000 });
}

// Submit → preview every attachment → confirm → skip the UAT-only verification steps.
export async function submitClaim(page: Page): Promise<{ confirmedAmount: number }> {
  const modal = page.locator('div.fixed.inset-0').filter({ hasText: 'Confirm attachments' }).last();
  const openModal = async () => {
    if (!(await modal.count())) await page.getByRole('button', { name: 'Submit Claim' }).first().click();
    await expect(modal).toBeVisible();
  };
  await openModal();
  const preview = modal.getByRole('button', { name: 'Preview', exact: true });
  for (let i = 0; i < 8 && (await preview.count()); i++) {
    await preview.first().click();
    await page.waitForTimeout(3_000);
    // Closing the preview also closes the confirm dialog, so it is reopened for the next file.
    await page.locator('div.fixed.inset-0').last().locator('button').first().click();
    await page.waitForTimeout(1_000);
    await openModal();
  }
  await modal.locator('input[type=checkbox]').check();
  await modal.getByRole('button', { name: /I have previewed all/ }).click();

  const confirm = page.locator('div.fixed.inset-0').last();
  await expect(confirm.getByText('Confirm Claim Posting')).toBeVisible({ timeout: 20_000 });
  const amount = (await confirm.innerText()).match(/Claim Amount:\s*([\d,]+(\.\d+)?)/)?.[1] ?? '';
  await confirm.getByText('Skip ECCIF OTP verification').click();
  await confirm.getByRole('button', { name: 'Proceed' }).click();
  const skip = page.getByRole('button', { name: /Skip Verification/i }).filter({ visible: true });
  await skip.last().click({ timeout: 20_000 }).catch(() => {});
  await expect(page.getByText('Claim Submitted').first()).toBeVisible({ timeout: 60_000 });
  return { confirmedAmount: Number(amount.replace(/,/g, '')) };
}

export type ClaimResult = { name: string; status: string; recordAmount: number; sentAmount: number; error: string };

// Reads what was saved and what went to SHA. A claim shows "Pending" at first and can still fail a
// minute or two later, so wait for it to leave Pending before judging it.
export async function claimResult(page: Page, crId: string, waitMs = 150_000): Promise<ClaimResult> {
  const backend = await Backend.open();
  try {
    const [first] = await backend.list('Scheme Claim', [['patient', '=', crId]], ['name'], 1);
    expect(first, `no Scheme Claim for ${crId}`).toBeTruthy();
    let doc = await backend.doc('Scheme Claim', first.name);
    for (const end = Date.now() + waitMs; doc.status === 'Pending' && Date.now() < end; ) {
      await page.waitForTimeout(10_000);
      doc = await backend.doc('Scheme Claim', first.name);
    }
    const record = await backend.doc('Shared Health Record', doc.claim_response_id);
    const claim = JSON.parse(record.cr_payload || '{}').entry?.map((e: any) => e.resource).find((r: any) => r.resourceType === 'Claim');
    return {
      name: doc.name,
      status: doc.status,
      recordAmount: Number(doc.claim_amount),
      sentAmount: Number(claim?.total?.value ?? NaN),
      error: String(doc.status_response || '').replace(/<[^>]+>/g, '').slice(0, 300)
    };
  } finally {
    await backend.close();
  }
}
