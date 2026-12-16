import type { Metadata } from 'next';
import { SiteAdminBoard } from '../../components/site-admin-board';
import { SiteEvents } from '../../components/site-events';
import { UUID_PATTERN } from '../../components/site-admin-api';
import { requireVerifiedSiteAdmin } from '../require-verified';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Events · Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ leagueId?: string | string[] }>;
}) {
  await requireVerifiedSiteAdmin();
  const { leagueId } = await searchParams;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-10 pb-14 md:px-6">
      <SiteAdminBoard
        title="Events"
        description="Every event on the site, newest first. Status changes happen on the event page."
        section="events"
      />
      <SiteEvents initialLeagueId={typeof leagueId === 'string' && UUID_PATTERN.test(leagueId) ? leagueId : ''} />
    </div>
  );
}
