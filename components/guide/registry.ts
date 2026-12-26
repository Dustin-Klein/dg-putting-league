import type { GuidePage, GuideSection } from './types';
import { setupPage } from './content/setup';
import { createNightPage } from './content/create-night';
import { leagueNightPage } from './content/league-night';
import { startBracketPage } from './content/start-bracket';
import { bracketPlayPage } from './content/bracket-play';
import { fixResultsPage } from './content/fix-results';
import { lateChangesPage } from './content/late-changes';
import { secondChancePage } from './content/second-chance';
import { handicapsPage } from './content/handicaps';
import { handicapsNightPage } from './content/handicaps-night';
import { scoringPage } from './content/scoring';
import { practicePage } from './content/practice';
import { playersPage } from './content/players';
import { troubleshootingPage } from './content/troubleshooting';
import { glossaryPage } from './content/glossary';

export { guideHref } from './href';

export const guidePages: readonly GuidePage[] = [
  setupPage,
  createNightPage,
  leagueNightPage,
  startBracketPage,
  bracketPlayPage,
  fixResultsPage,
  lateChangesPage,
  secondChancePage,
  handicapsPage,
  handicapsNightPage,
  scoringPage,
  playersPage,
  practicePage,
  troubleshootingPage,
  glossaryPage,
];

export function findPage(slug: string): GuidePage | undefined {
  return guidePages.find((page) => page.slug === slug);
}

/** Resolves `'<slug>'` or `'<slug>#<id>'`; a bare slug resolves with no section. */
export function findSection(to: string): { page: GuidePage; section?: GuideSection } | undefined {
  const [slug, id, ...rest] = to.split('#');
  const page = findPage(slug);
  if (!page || rest.length > 0) return undefined;
  if (id === undefined) return { page };
  const section = page.sections.find((s) => s.id === id);
  return section ? { page, section } : undefined;
}

export function adjacentPages(slug: string): { previous?: GuidePage; next?: GuidePage } {
  const index = guidePages.findIndex((page) => page.slug === slug);
  if (index === -1) return {};
  return { previous: guidePages[index - 1], next: guidePages[index + 1] };
}
