'use client';

import { Fragment, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils/utils';

/** A full UUID that wraps only between hyphen blocks, with a copy button. */
export function UuidText({ value, label, className }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  // Line breaking forbids a break between "-" and a digit, so explicit <wbr>s are needed.
  const blocks = value.split('-');

  return (
    <span className={cn('flex min-w-0 items-start gap-1', className)}>
      <code className="min-w-0 pt-1 font-mono text-[13px] leading-snug wrap-break-word" translate="no">
        {blocks.map((block, i) =>
          i < blocks.length - 1 ? (
            <Fragment key={i}>
              {block}-<wbr />
            </Fragment>
          ) : (
            block
          )
        )}
      </code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => setCopied(false)
          );
        }}
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
        title={copied ? 'Copied' : 'Copy'}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      </button>
    </span>
  );
}
