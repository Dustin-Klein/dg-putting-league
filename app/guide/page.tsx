import type { Metadata } from 'next';
import Link from 'next/link';
import { guideHref, guidePages } from '@/components/guide/registry';
import type { GuideAudience, GuidePage } from '@/components/guide/types';

export const metadata: Metadata = {
  title: 'Guide · DG Putting League',
  description: 'How to set up a league, run a league night, keep score and fix what goes wrong.',
};

const GROUPS: { audience: GuideAudience; heading: string }[] = [
  { audience: 'Organizers', heading: 'For organizers' },
  { audience: 'Scorers', heading: 'For scorers' },
  { audience: 'Players', heading: 'For players' },
];

const CARD_LABELS: Record<string, string> = { troubleshooting: 'Something went wrong?' };

function PageCard({ page }: { page: GuidePage }) {
  return (
    <li>
      <Link
        href={guideHref(page.slug)}
        className="flex h-full flex-col gap-1.5 rounded-2xl border bg-card p-[18px] hover:border-foreground/40"
      >
        <span className="text-lg font-semibold">{CARD_LABELS[page.slug] ?? page.title}</span>
        <span className="text-sm text-muted-foreground">{page.summary}</span>
      </Link>
    </li>
  );
}

export default function GuideIndexPage() {
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-8 px-4 pt-10 pb-14 md:px-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="font-score text-5xl leading-none font-bold">Guide</h1>
        <p className="text-base text-muted-foreground">
          How to set up a league, run a league night, keep score and fix what goes wrong.
        </p>
      </div>

      <ul className="grid gap-3 sm:grid-cols-2">
        {guidePages
          .filter((page) => page.audience === 'Everyone')
          .map((page) => (
            <PageCard key={page.slug} page={page} />
          ))}
      </ul>

      {GROUPS.map(({ audience, heading }) => (
        <section key={audience} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{heading}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {guidePages
              .filter((page) => page.audience === audience)
              .map((page) => (
                <PageCard key={page.slug} page={page} />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
