import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import GuideSlugPage, { generateStaticParams } from '@/app/guide/[slug]/page';
import GuideIndexPage from '@/app/guide/page';
import { HelpLink } from '../help-link';
import { findSection, guidePages } from '../registry';

jest.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const ROOT = path.resolve(__dirname, '../../..');
const GUIDE_DIR = path.join('components', 'guide');

/** Other pages and the app link to these ids: pages may add sections but never drop one of these. */
const ANCHOR_CONTRACT: Record<string, string[]> = {
  setup: ['roles', 'create-league', 'league-admins', 'choose-format', 'team-formats', 'seeding', 'pools', 'bracket-formats', 'delete-and-restore'],
  'create-night': ['create-event', 'copy-players', 'fixed-after-creation', 'fees-and-payouts', 'venue', 'first-night-checklist'],
  'league-night': ['run-of-show', 'open-event', 'check-in', 'roster-screen', 'qualification', 'share-scoring'],
  'start-bracket': ['roster-check', 'team-preview', 'build-teams-by-hand', 'blocked-start', 'floater', 'what-happens'],
  'bracket-play': ['bracket-tab', 'present-on-tv', 'lanes', 'lane-maintenance', 'manage-lanes', 'admin-scoring', 'grand-final-reset', 'payouts', 'complete-event', 'after-the-night'],
  'fix-results': ['fix-a-score', 'reset-match', 'edit-bracket', 'clear-placements'],
  'late-changes': ['missed-player-menu', 'substitute', 'late-team', 'reopen-registration', 'leaves-early'],
  'second-chance': ['what-it-is', 'create-second-chance', 'add-second-chance-players', 'run-second-chance', 'lend-lanes'],
  handicaps: ['how-zones-work', 'turn-on-handicaps', 'zone-ladder', 'handicap-settings', 'starting-zones', 'change-zone', 'review-queue'],
  'handicaps-night': ['distances-tonight', 'zone-on-the-night', 'dont-count', 'after-an-event'],
  scoring: ['get-in', 'qualification-scoring', 'pick-lane', 'score-a-match', 'resume-scoring', 'overtime', 'review-and-submit', 'david-scoring', 'scoring-problems'],
  players: ['find-yourself', 'claim-profile', 'already-claimed', 'your-stats', 'your-zone', 'watch-live', 'account'],
  practice: ['start', 'putting-practice', 'ladder', 'pressure-18', 'results'],
  troubleshooting: [
    'wrong-score-before-submit', 'wrong-score-after-submit', 'winner-flipped', 'wrong-qualification-score', 'missed-player',
    'player-leaves-early', 'wrong-player-entered', 'lane-problem', 'displaced-match', 'wrong-zone', 'odd-player-count',
    'cant-start-bracket', 'scorer-cant-get-in', 'scorer-phone-died', 'match-has-no-lane', 'wrong-event-settings',
    'deleted-by-mistake', 'public-cant-see-event', 'second-chance-late-entry', 'forgot-to-complete',
  ],
  glossary: [
    'pfa', 'pool', 'default-pool', 'seed', 'zone', 'zone-period', 'floater', 'bye', 'frame', 'bonus-point', 'overtime',
    'double-elimination', 'single-elimination', 'grand-final', 'bracket-reset', 'third-place-match', 'qualification-round',
    'access-code', 'second-chance', 'lane-queue', 'maintenance', 'waived', 'pot', 'ppf', 'make-percent', 'verified-history',
  ],
};

interface SourceFile {
  file: string;
  text: string;
}

function readSources(dirs: string[]): SourceFile[] {
  const files: SourceFile[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(rel);
      } else if (/\.tsx?$/.test(entry.name)) {
        files.push({ file: rel, text: fs.readFileSync(path.join(ROOT, rel), 'utf8') });
      }
    }
  };
  dirs.forEach(walk);
  return files;
}

const isGuideFile = (file: string) => file.startsWith(GUIDE_DIR + path.sep);
const isGuideRoute = (file: string) => file.startsWith(path.join('app', 'guide') + path.sep);

/** Returns `{ file, target }` for every guide link, with `target: null` when it isn't a string literal. */
function extractGuideTargets(sources: SourceFile[]): { file: string; target: string | null }[] {
  const found: { file: string; target: string | null }[] = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/\bguideHref\(\s*([^)]*?)\s*\)/g)) {
      const literal = /^(['"`])([^'"`]*)\1$/.exec(m[1]);
      // The guide's own helpers and routes build hrefs from registry data.
      if (!literal && (isGuideFile(file) || isGuideRoute(file))) continue;
      found.push({ file, target: literal ? literal[2] : null });
    }
    for (const m of text.matchAll(/<(?:GuideLink|HelpLink)\b[^>]*?\bto\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(['"`])([^'"`]*)\3\s*\}|(\{))/g)) {
      found.push({ file, target: m[5] ? null : (m[1] ?? m[2] ?? m[4]) });
    }
  }
  return found;
}

function findRawGuideAnchors(sources: SourceFile[]): string[] {
  return sources
    .filter(({ file }) => !isGuideFile(file))
    .flatMap(({ file, text }) => [...text.matchAll(/\/guide\/[\w-]*#[\w-]*/g)].map((m) => `${file}: ${m[0]}`));
}

const normalize = (text: string) =>
  text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

const isDynamicUi = (attrs: string) => /^\s*dynamic(\s*=\s*\{\s*true\s*\})?\s*$/.test(attrs);

/** `<Ui>` labels (all but `<Ui dynamic>`) that don't appear verbatim in `appSource`. */
function findMissingLabels(guideSources: SourceFile[], appSource: string): string[] {
  const haystack = normalize(appSource);
  return guideSources.flatMap(({ file, text }) =>
    [...text.matchAll(/<Ui(\s[^>]*)?>([\s\S]*?)<\/Ui>/g)]
      .filter((m) => !isDynamicUi(m[1] ?? ''))
      .map((m) => normalize(m[2]))
      .filter((label) => label.includes('{') || label.includes('<') || !haystack.includes(label))
      .map((label) => `${file}: <Ui>${label}</Ui>`),
  );
}

const repoSources = readSources(['app', 'components', 'lib']);

describe('guide pages', () => {
  it('lists every page once, in a stable order, with the contract anchors', () => {
    expect(guidePages.map((p) => p.slug)).toEqual(Object.keys(ANCHOR_CONTRACT));
    for (const page of guidePages) {
      const ids = page.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expect.arrayContaining(ANCHOR_CONTRACT[page.slug]));
    }
  });

  it('prerenders exactly the registered pages', () => {
    expect(generateStaticParams()).toEqual(guidePages.map((p) => ({ slug: p.slug })));
  });

  it.each(guidePages.map((p) => p.slug))('renders /guide/%s with each section id exactly once', async (slug) => {
    const page = guidePages.find((p) => p.slug === slug)!;
    const { container } = render(await GuideSlugPage({ params: Promise.resolve({ slug }) }));

    expect(screen.getByRole('heading', { level: 1, name: page.title })).toBeInTheDocument();
    for (const section of page.sections) {
      expect(container.querySelectorAll(`[id="${section.id}"]`)).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 2, name: section.title })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute('href', '/guide');
  });

  it('links neighbouring pages', async () => {
    render(await GuideSlugPage({ params: Promise.resolve({ slug: guidePages[1].slug }) }));
    const pager = screen.getByRole('navigation', { name: 'Guide pages' });
    expect(pager.querySelector('a[rel="prev"]')).toHaveAttribute('href', `/guide/${guidePages[0].slug}`);
    expect(pager.querySelector('a[rel="next"]')).toHaveAttribute('href', `/guide/${guidePages[2].slug}`);
  });

  it('returns not found for an unknown page', async () => {
    await expect(GuideSlugPage({ params: Promise.resolve({ slug: 'nope' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('indexes every page', () => {
    render(<GuideIndexPage />);
    for (const page of guidePages) {
      expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === `/guide/${page.slug}`)).toBe(true);
    }
    expect(screen.getByRole('link', { name: /Something went wrong\?/ })).toHaveAttribute('href', '/guide/troubleshooting');
  });
});

describe('HelpLink', () => {
  it('opens the guide section in a new tab', () => {
    render(<HelpLink to="bracket-play#lane-maintenance" />);
    const link = screen.getByRole('link', { name: /How do I/ });
    expect(link).toHaveAttribute('href', '/guide/bracket-play#lane-maintenance');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener');
  });
});

describe('guide link targets', () => {
  it('resolves pages and sections, and rejects unknown ones', () => {
    expect(findSection('setup')?.section).toBeUndefined();
    expect(findSection('setup#pools')?.section?.id).toBe('pools');
    expect(findSection('setup#missing')).toBeUndefined();
    expect(findSection('nope')).toBeUndefined();
    expect(findSection('setup#pools#x')).toBeUndefined();
  });

  it('finds literal and non-literal targets', () => {
    const found = extractGuideTargets([
      {
        file: 'app/x.tsx',
        text: `<HelpLink to="setup#missing" /> <GuideLink className="a" to={'glossary#pfa'}>x</GuideLink>
               <HelpLink to={target} /> guideHref('scoring')`,
      },
    ]);
    expect(found.map((f) => f.target)).toEqual(['scoring', 'setup#missing', 'glossary#pfa', null]);
  });

  it('finds targets with whitespace around =', () => {
    const found = extractGuideTargets([
      { file: 'app/x.tsx', text: `<HelpLink to = "setup#missing" />\n<GuideLink\n  to=\n  {'glossary#pfa'}>x</GuideLink>` },
    ]);
    expect(found.map((f) => f.target)).toEqual(['setup#missing', 'glossary#pfa']);
  });

  it('every guide link in app/, components/ and lib/ resolves', () => {
    const broken = extractGuideTargets(repoSources)
      .filter(({ target }) => target === null || !findSection(target))
      .map(({ file, target }) => `${file}: ${target ?? '(not a string literal)'}`);
    expect(broken).toEqual([]);
  });

  it('flags raw /guide/…# strings', () => {
    expect(findRawGuideAnchors([{ file: 'app/x.tsx', text: 'href="/guide/setup#pools"' }])).toHaveLength(1);
    expect(findRawGuideAnchors([{ file: path.join(GUIDE_DIR, 'x.tsx'), text: '"/guide/setup#pools"' }])).toHaveLength(0);
  });

  it('no raw /guide/…# strings outside components/guide/', () => {
    expect(findRawGuideAnchors(repoSources)).toEqual([]);
  });
});

describe('quoted UI labels', () => {
  const guideContent = repoSources.filter(({ file }) => isGuideFile(file));
  const appSource = repoSources
    .filter(({ file }) => !isGuideFile(file) && !isGuideRoute(file))
    .map(({ text }) => text)
    .join('\n');

  it('matches labels after decoding entities and whitespace, and skips dynamic ones', () => {
    const app = `<Button>What&apos;s\n   new?</Button>`;
    const guide = (text: string) => [{ file: 'g.tsx', text }];
    expect(findMissingLabels(guide(`<Ui>What's new?</Ui>`), app)).toEqual([]);
    expect(findMissingLabels(guide(`<Ui>What&apos;s new?</Ui>`), app)).toEqual([]);
    expect(findMissingLabels(guide(`<Ui>Not a label</Ui>`), app)).toEqual(['g.tsx: <Ui>Not a label</Ui>']);
    expect(findMissingLabels(guide(`<Ui>Review {n} players</Ui>`), app)).toHaveLength(1);
    expect(findMissingLabels(guide(`<Ui dynamic>Review 12 players</Ui>`), app)).toEqual([]);
    expect(findMissingLabels(guide(`<Ui dynamic={true}>Review 12 players</Ui>`), app)).toEqual([]);
    expect(findMissingLabels(guide(`<Ui dynamic={false}>Not a label</Ui>`), app)).toHaveLength(1);
    expect(findMissingLabels(guide(`<Ui className="x">Not a label</Ui>`), app)).toHaveLength(1);
  });

  it('every static <Ui> label in the guide exists in the app source', () => {
    expect(findMissingLabels(guideContent, appSource)).toEqual([]);
  });
});
