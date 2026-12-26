import Link from 'next/link';
import { AdminBadge } from '@/components/league/league-board';
import { cn } from '@/lib/utils/utils';

export type SiteAdminSection = 'overview' | 'leagues' | 'owners' | 'events' | 'claims' | 'deleted' | 'access';

const SECTIONS: { id: SiteAdminSection; label: string; href: string }[] = [
  { id: 'overview', label: 'Overview', href: '/admin/site' },
  { id: 'leagues', label: 'Leagues', href: '/admin/site/leagues' },
  { id: 'owners', label: 'Owners', href: '/admin/site/owners' },
  { id: 'events', label: 'Events', href: '/admin/site/events' },
  { id: 'claims', label: 'Player claims', href: '/admin/site/claims' },
  { id: 'deleted', label: 'Deleted', href: '/admin/site/deleted' },
  { id: 'access', label: 'Access & players', href: '/admin/site?view=access' },
];

export function SiteAdminNav({ current }: { current: SiteAdminSection }) {
  return (
    <nav aria-label="Site admin">
      {/* Wraps instead of scrolling so every tab, including the current one, stays visible on a phone. */}
      <ul className="flex flex-wrap gap-1">
        {SECTIONS.map((section) => {
          const active = section.id === current;
          return (
            <li key={section.id}>
              {/* Not prefetched: privileged pages render only after the server rechecks verification. */}
              <Link
                href={section.href}
                prefetch={false}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-10 items-center rounded-full px-4 text-[15px] font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  active ? 'bg-foreground text-background' : 'text-foreground/80 hover:bg-white/10 hover:text-foreground'
                )}
              >
                {section.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The dark scoreboard header shared by every site admin page; the nav shows only once verified. */
export function SiteAdminBoard({
  title,
  description,
  section,
  aside,
}: {
  title: string;
  description: React.ReactNode;
  /** Omit while the MFA gate is still open. */
  section?: SiteAdminSection;
  aside?: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby="site-admin-title"
      className="dark flex flex-col gap-5 rounded-[18px] border bg-board px-5 py-6 text-foreground sm:px-[30px] sm:py-[26px]"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-col gap-2">
          <AdminBadge>Site operations</AdminBadge>
          <h1 id="site-admin-title" className="font-score text-5xl leading-[0.95] font-bold sm:text-[64px]">
            {title}
          </h1>
          <p className="text-base text-foreground/80">{description}</p>
        </div>
        {aside}
      </div>
      {section && <SiteAdminNav current={section} />}
    </section>
  );
}
