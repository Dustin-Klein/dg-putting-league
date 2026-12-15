import type { ReactNode } from 'react';
import { getAdminSessionIdentity } from '@/lib/services/auth';
import { AdminSessionBoundary } from './admin-session-boundary';

/** Shared by the admin section layouts; the identity only lets the client discard stale UI. */
export async function AdminSessionLayout({ children }: { children: ReactNode }) {
  const identity = await getAdminSessionIdentity();
  return (
    <AdminSessionBoundary identity={identity && { userId: identity.userId, sessionId: identity.sessionId }}>
      {children}
    </AdminSessionBoundary>
  );
}
