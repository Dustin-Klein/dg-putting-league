import type { Metadata } from 'next';
import { SiteAdminBoard } from '../../components/site-admin-board';
import { SiteClaims } from '../../components/site-claims';
import { requireVerifiedSiteAdmin } from '../require-verified';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Player claims · Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteClaimsPage() {
  await requireVerifiedSiteAdmin();

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-10 pb-14 md:px-6">
      <SiteAdminBoard
        title="Player claims"
        description="Accounts asking to be linked to a player, and the accounts already linked. Confirm who is asking before you approve."
        section="claims"
      />
      <SiteClaims />
    </div>
  );
}
