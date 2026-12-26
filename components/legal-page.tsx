import type { ReactNode } from 'react';
import { LEGAL_CONTACT_EMAIL, LEGAL_EFFECTIVE_DATE } from '@/lib/legal';

export function LegalPage({ title, children, effectiveDate = LEGAL_EFFECTIVE_DATE }: { title: string; children: ReactNode; effectiveDate?: string }) {
  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-8 px-4 pt-10 pb-14 md:px-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="font-score text-5xl leading-none font-bold">{title}</h1>
        <p className="text-base text-muted-foreground">Effective {effectiveDate}</p>
      </div>
      <div className="flex flex-col gap-7 text-[15px] leading-relaxed">{children}</div>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function ContactEmail() {
  return (
    <a
      href={`mailto:${LEGAL_CONTACT_EMAIL}`}
      className="font-semibold wrap-break-word text-info underline-offset-4 hover:underline"
    >
      {LEGAL_CONTACT_EMAIL}
    </a>
  );
}
