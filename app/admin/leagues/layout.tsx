import type { ReactNode } from 'react';
import { AdminSessionLayout } from '../components/admin-session-layout';

export default function LeaguesLayout({ children }: { children: ReactNode }) {
  return <AdminSessionLayout>{children}</AdminSessionLayout>;
}
