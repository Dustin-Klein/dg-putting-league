import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSiteAdminAccess } from '@/lib/services/auth/auth-service';
import { SiteAdminConsole } from './components/site-admin-console';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Site admin · DG Putting League',
  robots: { index: false, follow: false },
};

export default async function SiteAdminPage() {
  // The proxy already redirects signed-out visitors; signed-in non-members get a 404.
  const access = await getSiteAdminAccess();
  if (!access.isSiteAdmin) notFound();

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 pb-14 md:px-6">
      <SiteAdminConsole />
    </div>
  );
}
