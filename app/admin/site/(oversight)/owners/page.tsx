import type { Metadata } from 'next';
import { SiteAdminBoard } from '../../components/site-admin-board';
import { SiteOwners } from '../../components/site-owners';
import { UUID_PATTERN } from '../../components/site-admin-api';
import { requireVerifiedSiteAdmin } from '../require-verified';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Owners · Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteOwnersPage({
  searchParams,
}: {
  searchParams: Promise<{ ownerId?: string | string[] }>;
}) {
  await requireVerifiedSiteAdmin();
  const { ownerId } = await searchParams;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-10 pb-14 md:px-6">
      <SiteAdminBoard
        title="Owners"
        description="Every account that owns a league, with its coverage and free nights. Both are shared across all the leagues it owns."
        section="owners"
      />
      <SiteOwners ownerId={typeof ownerId === 'string' && UUID_PATTERN.test(ownerId) ? ownerId.toLowerCase() : undefined} />
    </div>
  );
}
