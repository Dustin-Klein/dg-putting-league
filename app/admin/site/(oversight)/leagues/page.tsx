import type { Metadata } from 'next';
import { SiteAdminBoard } from '../../components/site-admin-board';
import { SiteLeagues } from '../../components/site-leagues';
import { requireVerifiedSiteAdmin } from '../require-verified';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Leagues · Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteLeaguesPage() {
  await requireVerifiedSiteAdmin();

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-10 pb-14 md:px-6">
      <SiteAdminBoard
        title="Leagues"
        description="Every league on the site, with its owner, admins and events. Changes made here are recorded."
        section="leagues"
      />
      <SiteLeagues />
    </div>
  );
}
