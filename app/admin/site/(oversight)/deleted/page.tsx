import type { Metadata } from 'next';
import { SiteAdminBoard } from '../../components/site-admin-board';
import { SiteDeleted } from '../../components/site-deleted';
import { requireVerifiedSiteAdmin } from '../require-verified';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Deleted · Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteDeletedPage() {
  await requireVerifiedSiteAdmin();

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-10 pb-14 md:px-6">
      <SiteAdminBoard
        title="Deleted"
        description="Every deleted event and league, newest first. Events deleted along with their league aren't listed separately."
        section="deleted"
      />
      <SiteDeleted />
    </div>
  );
}
