import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PracticeSet } from '@/lib/types/practice';

export function FreeRecorder({ last, save }: { last?: PracticeSet; save: (set: PracticeSet) => void }) {
  const [distance, setDistance] = useState(String(last?.distanceFt ?? 15));
  const [count, setCount] = useState(String(last?.attempts ?? 5));
  const distanceFt = Number(distance);
  const attempts = Number(count);
  const validDistance = Number.isInteger(distanceFt) && distanceFt >= 1 && distanceFt <= 100;
  const validCount = Number.isInteger(attempts) && attempts >= 1 && attempts <= 20;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1 text-sm font-semibold">Distance (ft)
          <Input type="number" inputMode="numeric" min={1} max={100} value={distance}
            aria-invalid={!validDistance} onChange={e => setDistance(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm font-semibold">Attempts
          <Input type="number" inputMode="numeric" min={1} max={20} value={count}
            aria-invalid={!validCount} onChange={e => setCount(e.target.value)} />
        </label>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {[10, 15, 20, 25, 30].map(ft => (
          <Button key={ft} variant={distanceFt === ft ? 'default' : 'outline'} className="px-0"
            aria-pressed={distanceFt === ft} onClick={() => setDistance(String(ft))}>{ft} ft</Button>
        ))}
      </div>
      {!validDistance || !validCount ? (
        <p role="alert">Enter whole numbers from 1 to 100 ft and 1 to 20 attempts.</p>
      ) : (
        <div>
          <p className="mb-2 text-sm font-semibold">Tap the number made to save</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {Array.from({ length: attempts + 1 }, (_, makes) => (
              <Button key={makes} className="h-14 px-0 font-score text-3xl" aria-label={makes + ' made'}
                onClick={() => save({ makes, distanceFt, attempts })}>{makes}</Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
