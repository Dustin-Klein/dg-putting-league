import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const seed: { leagueId: string; eventId: string; accessCode: string; playerNumber: number } = JSON.parse(
  readFileSync(path.join(__dirname, '.seed.json'), 'utf8')
);

// The bracket marks a match idle 2 minutes after it gets a lane. A fixed clock well
// after the seed makes every laned match idle, whenever the tests run.
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2030-01-01T18:00:00Z') });
});

async function snap(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    stylePath: path.join(__dirname, 'screenshot.css'),
  });
}

test('home', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Keep score from your phone.' })).toBeVisible();
  await snap(page, 'home');
});

test('login', async ({ page }) => {
  await page.goto('/auth/login');
  await expect(page.getByRole('button', { name: /log ?in|sign ?in/i })).toBeVisible();
  await snap(page, 'login');
});

test('leagues', async ({ page }) => {
  await page.goto('/leagues');
  await expect(page.getByRole('link', { name: 'Thursday Night Putting', exact: true })).toBeVisible();
  await snap(page, 'leagues');
});

test('league', async ({ page }) => {
  await page.goto(`/leagues/${seed.leagueId}`);
  await expect(page.getByRole('heading', { name: 'Thursday Night Putting' })).toBeVisible();
  await snap(page, 'league');
});

test('bracket', async ({ page }) => {
  await page.goto(`/event/${seed.eventId}/bracket`);
  await expect(page.getByText('Avery Lund').first()).toBeVisible();
  await snap(page, 'bracket');
});

test('lanes', async ({ page }) => {
  await page.goto(`/event/${seed.eventId}/bracket`);
  await page.getByRole('button', { name: 'Lanes', exact: true }).click();
  await expect(page.getByRole('table', { name: /scores$/ }).first()).toBeVisible();
  // Phones show one lane at a time: pick the one with scores. Wide screens have no lane buttons.
  const scoredLane = page.getByRole('button', { name: /\d–\d/ });
  if (await scoredLane.count()) await scoredLane.first().click();
  await expect(page.getByRole('row', { name: /Frame 1/ }).first()).toBeVisible();
  await snap(page, 'lanes');
});

test('event stats', async ({ page }) => {
  await page.goto(`/event/${seed.eventId}/stats`);
  await expect(page.getByRole('heading', { name: 'Players' })).toBeVisible();
  await snap(page, 'event-stats');
});

test('players', async ({ page }) => {
  await page.goto('/players');
  // The page lists nothing until a search.
  await page.getByPlaceholder('Search players...').fill('Avery');
  await expect(page.getByText('Avery Lund').first()).toBeVisible();
  await snap(page, 'players');
});

test('player', async ({ page }) => {
  await page.goto(`/player/${seed.playerNumber}`);
  await expect(page.getByText('Avery Lund').first()).toBeVisible();
  await snap(page, 'player');
});

test('score entry', async ({ page }) => {
  await page.goto('/score');
  await expect(page.getByLabel('Access Code')).toBeVisible();
  await snap(page, 'score-entry');
});

test('scoring: match list and match', async ({ page }) => {
  await page.goto('/score');
  await page.getByLabel('Access Code').fill(seed.accessCode);
  await page.getByLabel('Access Code').press('Enter');
  await page.waitForURL('**/score/matches');
  // The seed leaves one match partly scored.
  const inProgress = page.getByText('In Progress');
  await expect(inProgress).toBeVisible();
  await snap(page, 'score-matches');

  await inProgress.click();
  await page.waitForURL('**/score/match/**');
  await page.waitForLoadState('networkidle');
  await snap(page, 'score-match');

  // Resuming PATCHes the match to running; stub it so the seed stays unchanged.
  await page.route('**/api/score/match/*', (route) =>
    route.request().method() === 'PATCH' ? route.fulfill({ json: { ok: true } }) : route.fallback()
  );
  await page.getByRole('button', { name: /resume scoring|begin scoring/i }).click();
  await expect(page.getByRole('navigation', { name: 'Frames' })).toBeVisible();
  await snap(page, 'score-frame');
});

test('scoring: David scoring', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('scoring_mode', 'david'));
  await page.goto('/score');
  await page.getByLabel('Access Code').fill(seed.accessCode);
  await page.getByLabel('Access Code').press('Enter');
  await page.waitForURL('**/score/matches');
  await page.getByText('In Progress').click();
  await page.waitForURL('**/score/match/**');
  await page.getByRole('button', { name: 'Resume scoring' }).click();
  await expect(page.getByRole('group', { name: /^Putts made by/ })).toHaveCount(4);
  await snap(page, 'score-match-david');
});
