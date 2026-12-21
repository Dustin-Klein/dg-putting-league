import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Construction, Lightbulb, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils/utils';
import { guideHref, type GuideTarget } from './href';
import type { GuidePage, GuideSection as GuideSectionData } from './types';

/**
 * A literal UI label. The guide test checks each one exists verbatim in the app's source; pass
 * `dynamic` when the label has values filled in (e.g. "Review 12 players").
 */
export function Ui({ children }: { children: ReactNode; dynamic?: boolean }) {
  return <span className="font-semibold text-foreground">{children}</span>;
}

export function GuideLink({ to, children }: { to: GuideTarget; children: ReactNode }) {
  return (
    <Link href={guideHref(to)} className="font-medium text-info underline-offset-4 hover:underline">
      {children}
    </Link>
  );
}

const CALLOUTS: Record<'tip' | 'gap' | 'warning', { label: string; icon: LucideIcon; className: string }> = {
  tip: { label: 'Tip', icon: Lightbulb, className: 'border-info/40 bg-info/10 [&_svg]:text-info' },
  gap: { label: 'Not in the app yet', icon: Construction, className: 'border-warning/40 bg-warning/10 [&_svg]:text-warning' },
  warning: {
    label: 'Warning',
    icon: TriangleAlert,
    className: 'border-destructive/40 bg-destructive/10 [&_svg]:text-destructive',
  },
};

export function Callout({ kind, children }: { kind: keyof typeof CALLOUTS; children: ReactNode }) {
  const { label, icon: Icon, className } = CALLOUTS[kind];
  return (
    <aside className={cn('flex gap-3 rounded-xl border p-4', className)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-sm font-semibold uppercase tracking-wide">{label}</p>
        {children}
      </div>
    </aside>
  );
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="flex list-decimal flex-col gap-2 pl-6 marker:font-semibold">{children}</ol>;
}

export function GuideSection({ section }: { section: GuideSectionData }) {
  return (
    <section id={section.id} aria-labelledby={`${section.id}-title`} className="flex scroll-mt-6 flex-col gap-3">
      <h2 id={`${section.id}-title`} className="text-2xl font-semibold tracking-tight">
        {section.title}
      </h2>
      <div className="flex flex-col gap-3 text-[15px] leading-relaxed [&_a]:break-words">{section.body}</div>
    </section>
  );
}

function TocLinks({ sections }: { sections: GuideSectionData[] }) {
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {sections.map((section) => (
        <li key={section.id}>
          <a href={`#${section.id}`} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {section.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

function PageNavLink({ page, direction }: { page: GuidePage; direction: 'previous' | 'next' }) {
  const isNext = direction === 'next';
  return (
    <Link
      href={guideHref(page.slug)}
      rel={isNext ? 'next' : 'prev'}
      className={cn(
        'flex min-w-0 flex-1 flex-col gap-1 rounded-xl border bg-card p-4 hover:border-foreground/40',
        isNext && 'items-end text-right',
      )}
    >
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        {!isNext && <ChevronLeft className="size-3.5" aria-hidden="true" />}
        {isNext ? 'Next' : 'Previous'}
        {isNext && <ChevronRight className="size-3.5" aria-hidden="true" />}
      </span>
      <span className="font-medium">{page.title}</span>
    </Link>
  );
}

export function GuideArticle({
  page,
  previous,
  next,
}: {
  page: GuidePage;
  previous?: GuidePage;
  next?: GuidePage;
}) {
  return (
    <div className="mx-auto w-full max-w-[760px] px-4 pt-10 pb-14 md:px-6 lg:grid lg:max-w-[1040px] lg:grid-cols-[minmax(0,760px)_220px] lg:gap-10">
      <article className="flex min-w-0 flex-col gap-8">
        <header className="flex flex-col gap-3">
          <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            <Link href="/guide" className="underline-offset-4 hover:text-foreground hover:underline">
              Guide
            </Link>
            <span aria-hidden="true"> / </span>
            <span>{page.audience}</span>
          </nav>
          <h1 className="font-score text-5xl leading-none font-bold">{page.title}</h1>
          <p className="text-base text-muted-foreground">{page.summary}</p>
        </header>

        <details className="rounded-xl border bg-card p-4 lg:hidden">
          <summary className="cursor-pointer text-sm font-semibold">On this page</summary>
          <div className="mt-3">
            <TocLinks sections={page.sections} />
          </div>
        </details>

        {page.sections.map((section) => (
          <GuideSection key={section.id} section={section} />
        ))}

        {(previous || next) && (
          <nav aria-label="Guide pages" className="flex flex-col gap-3 border-t pt-6 sm:flex-row">
            {previous && <PageNavLink page={previous} direction="previous" />}
            {next && <PageNavLink page={next} direction="next" />}
          </nav>
        )}
      </article>

      <nav aria-label="On this page" className="hidden lg:block">
        {/* Not sticky: overflow-x on html and body (globals.css) leaves sticky no scroll container.
            Fixed with auto offsets keeps its unscrolled spot in this column. */}
        <div className="fixed flex max-h-[calc(100dvh-10rem)] w-[220px] flex-col gap-3 overflow-y-auto">

          <p className="text-sm font-semibold">On this page</p>
          <TocLinks sections={page.sections} />
        </div>
      </nav>
    </div>
  );
}
