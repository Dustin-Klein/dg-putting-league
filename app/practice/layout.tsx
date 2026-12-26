import type { ReactNode } from 'react';
import { AdminSessionLayout } from '../admin/components/admin-session-layout';

export const metadata = {
  title: 'Practice · DG Putting League',
  robots: { index: false, follow: false },
};

export default function PracticeLayout({ children }: { children: ReactNode }) {
  return <AdminSessionLayout>{children}</AdminSessionLayout>;
}
