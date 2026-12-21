import type { ReactNode } from 'react';
import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils/utils';
import { guideHref, type GuideTarget } from './href';

/** Opens in a new tab so an open dialog or a half-scored match survives the detour. */
export function HelpLink({
  to,
  children = 'How do I…?',
  className,
}: {
  to: GuideTarget;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <a
      href={guideHref(to)}
      target="_blank"
      rel="noopener"
      className={cn('inline-flex items-center gap-1 text-sm text-info underline-offset-4 hover:underline', className)}
    >
      <CircleHelp className="size-4 shrink-0" aria-hidden="true" />
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
