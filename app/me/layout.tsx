import type { ReactNode } from 'react';
import { AdminSessionLayout } from '../admin/components/admin-session-layout';

export default function MyPlayerLayout({ children }: { children: ReactNode }) {
  return <AdminSessionLayout>{children}</AdminSessionLayout>;
}
