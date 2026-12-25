import type { BracketViewChoice } from '@/lib/hooks/use-lane-board';
import { cn } from '@/lib/utils/utils';

const VIEWS: { value: BracketViewChoice; label: string }[] = [
  { value: 'bracket', label: 'Bracket' },
  { value: 'lanes', label: 'Lanes' },
];

/** Switches a bracket page between the bracket and what every lane is playing. */
export function ViewSwitch({ view, onChange }: { view: BracketViewChoice; onChange: (view: BracketViewChoice) => void }) {
  return (
    <div role="group" aria-label="View" className="inline-flex h-11 shrink-0 rounded-lg bg-muted p-1 text-muted-foreground">
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={cn(
            'rounded-md px-4 text-sm font-semibold transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            view === value ? 'bg-card text-foreground shadow-xs' : 'hover:text-foreground'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
