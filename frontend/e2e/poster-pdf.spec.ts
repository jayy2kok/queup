import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { createQueue, seedShopAndQueue } from './api';
import { e2eStamp, signInBusiness } from './helpers';

/** Reads a downloaded PDF and inflates any FlateDecode content streams for assertions. */
function decodePdf(filePath: string): string {
  const bytes = readFileSync(filePath);
  const raw = bytes.toString('latin1');
  const parts = [raw];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match = streamRegex.exec(raw);
  while (match !== null) {
    try {
      parts.push(inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1'));
    } catch {
      parts.push(match[1]);
    }
    match = streamRegex.exec(raw);
  }
  return parts.join('\n');
}

test('downloads an A4 QR poster PDF from Settings and supports choosing among multiple queues', async ({
  page,
}) => {
  const stamp = e2eStamp();
  const { shop } = await seedShopAndQueue(stamp);
  const businessName = `Cafe ${stamp}`;

  await signInBusiness(page, shop.ownerPhone);

  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Shop QR Code & Poster' })).toBeVisible();

  // Single-queue shop: no selector shown; downloads <Walk-in>, <Business Name>.
  await expect(page.getByLabel('Queue label on poster')).toHaveCount(0);

  const [singleDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Download Print Poster \(PDF\)/i }).click(),
  ]);
  expect(singleDownload.suggestedFilename()).toBe(`${shop.slug}-walk-in-qr-poster.pdf`);
  const singlePath = await singleDownload.path();
  expect(singlePath).toBeTruthy();

  const singlePdf = decodePdf(singlePath as string);
  expect(singlePdf.startsWith('%PDF-')).toBe(true);
  expect(singlePdf).toMatch(/\/MediaBox \[0 0 595\.2[78]\d* 841\.8[89]\d*\]/);
  expect(singlePdf).toContain('QueUp');
  expect(singlePdf).toContain('Scan to Join the Que');
  expect(singlePdf).toContain(`Walk-in, ${businessName}`);
  expect(singlePdf).toContain('416.69');

  // Add a second queue and test the header QR modal + queue selector.
  await createQueue(shop.ownerToken, { name: 'Priority Desk', prefix: 'B' });
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Live Deck' })).toBeVisible();

  await page.getByRole('button', { name: 'Download QR Poster' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const queueSelect = dialog.getByLabel('Queue label on poster');
  await expect(queueSelect).toBeVisible();
  await queueSelect.selectOption({ label: 'Priority Desk' });

  const [multiDownload] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: /Download Print Poster \(PDF\)/i }).click(),
  ]);
  expect(multiDownload.suggestedFilename()).toBe(`${shop.slug}-priority-desk-qr-poster.pdf`);
  const multiPath = await multiDownload.path();
  expect(multiPath).toBeTruthy();

  const multiPdf = decodePdf(multiPath as string);
  expect(multiPdf).toContain('Scan to Join the Que');
  expect(multiPdf).toContain(`Priority Desk, ${businessName}`);
});
