import { redirect } from 'next/navigation';
import { getSiteAdminAccess } from '@/lib/services/auth/auth-service';

/** Anyone without a live grant and a TOTP-verified session goes to the gate, which decides what they see. */
export async function requireVerifiedSiteAdmin() {
  const access = await getSiteAdminAccess();
  if (!access.isSiteAdmin || !access.aal2) redirect('/admin/site');
}
