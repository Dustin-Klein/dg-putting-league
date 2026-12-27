import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// Keep a real clock for Supabase's short-lived session, independent of pages.spec.ts.
test('private putting practice recorder', async ({ page, request, isMobile }) => {
  test.skip(!isMobile, 'Phone recorder');
  const auth = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
  expect(['127.0.0.1', 'localhost']).toContain(auth.hostname);
  const email = `practice-${randomUUID()}@example.com`;
  const password = randomUUID();
  const signup = await request.post(new URL('/auth/v1/signup', auth).href, {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! },
    data: { email, password },
    maxRedirects: 0,
  });
  expect(signup.ok()).toBe(true);

  // Enter via client navigation to cover the cached signed-out redirect.
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('menuitem', { name: 'Practice', exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/login\?next=%2Fpractice$/);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: '3 made' }).click();
  await expect(page.getByText('Last set · 3/5 at 15 ft')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot('practice.png', {
    fullPage: true,
    stylePath: path.join(__dirname, 'screenshot.css'),
  });
});
