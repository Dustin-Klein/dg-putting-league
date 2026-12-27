import type { GameTile } from '@/lib/utils/practice-games';

export function GameTiles({ tiles }: { tiles: GameTile[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {tiles.map(({ value, label }) => (
        <div key={label} className="space-y-1 rounded-lg bg-muted px-3 py-2.5">
          <p className="font-score text-2xl leading-none font-bold">{value}</p>
          <p className="text-xs text-balance text-muted-foreground">{label}</p>
        </div>
      ))}
    </div>
  );
}
