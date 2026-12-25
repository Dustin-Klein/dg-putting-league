import { cn } from '@/lib/utils/utils';

const CHAINS = [
  'M70 62 Q84 100 88 122', 'M82 62 Q91.5 100 92.8 122', 'M94 62 Q99 100 97.6 122',
  'M106 62 Q106.5 100 102.4 122', 'M118 62 Q114 100 107.2 122', 'M130 62 Q121.5 100 112 122',
];

/** A putting basket with the lane number on its plate, drawn in the current text color. Decorative. */
export function LaneBasket({ label, className }: { label: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 200 196"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      aria-hidden="true"
      className={cn('block', className)}
    >
      <path d="M100 122V194" strokeWidth="7" />
      <rect x="58" y="2" width="84" height="54" rx="10" fill="currentColor" stroke="none" />
      <path d="M54 60H146" strokeWidth="7" />
      <g opacity=".6">{CHAINS.map((d) => <path key={d} d={d} />)}</g>
      <path d="M46 124H154L146 156H54Z" strokeWidth="5" className="fill-background" />
      <path d="M73 126L76 154M100 126V154M127 126L124 154" opacity=".6" />
      <text x="100" y="45" textAnchor="middle" fontSize="48" stroke="none" className="fill-background font-score font-bold">
        {label.replace(/^lane\s+/i, '')}
      </text>
    </svg>
  );
}
