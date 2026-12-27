import type { PracticeFetch } from '@/lib/hooks/use-practice';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PRACTICE_MODES, type PracticeMode, type PracticeSession, type PracticeSet, type PracticeStats } from '@/lib/types/practice';
import type { GameProgress } from '@/lib/utils/practice-rules';
import { modeName } from './history';

const instructions = {
  free: 'Choose a distance and record each set. Only you can see your results.',
  ladder: 'Throw six sets of five putts (30 total). Start at 10 ft. Make 4–5 to move back 5 ft, 3 to stay or 0–2 to move closer. Stay between 10 and 30 ft. Each make earns 1 point at 10 ft, increasing by 1 every 5 ft up to 5 points.',
  pressure_18: 'Use one putter for 18 throws. Putt once each from 15, 25 and 20 ft. Change angle after each trio for six rounds. Each make earns 1 point.',
};

export function ModePicker({ start }: { start: (mode: PracticeMode) => void }) {
  const [mode, setMode] = useState<PracticeMode>('free');
  return (
    <>
      <div className="grid grid-cols-3 gap-1.5">
        {PRACTICE_MODES.map(value => (
          <Button key={value} aria-pressed={mode === value} variant={mode === value ? 'default' : 'outline'}
            className="h-auto min-h-11 whitespace-normal px-1 py-1 text-xs sm:text-sm" onClick={() => setMode(value)}>{modeName[value]}</Button>
        ))}
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">{instructions[mode]}</p>
      <Button size="lg" className="w-full" onClick={() => start(mode)}>Start</Button>
    </>
  );
}

export function GameRecorder({ game, count, save }: {
  game: GameProgress;
  count: number;
  save: (set: PracticeSet) => void;
}) {
  const { next, points, totalSets } = game;
  const pressure = totalSets === 18;
  return (
    <div className="space-y-3">
      <div aria-live="polite" className="space-y-2">
        <p className="flex items-center justify-between text-sm font-semibold">
          {count} of {totalSets} {pressure ? 'putts' : 'sets'} complete
          <strong className="font-score text-2xl">{points} pts</strong>
        </p>
        <progress className="block h-2 w-full accent-primary" aria-label="Game progress" value={count} max={totalSets} />
        {next ? (
          <div className="py-2 text-center">
            <p className="font-score text-5xl font-bold">{next.distanceFt} ft</p>
            <p className="text-sm text-muted-foreground">
              {pressure ? (count && count % 3 === 0 ? 'Change angle · One putt' : 'One putt') :
                'Five putts · Tap the number made'}
            </p>
          </div>
        ) : <p>All throws recorded. Undo to correct the last entry or finish to save your score.</p>}
      </div>
      {next && (
        <div className={pressure ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-3 gap-2 sm:grid-cols-6'}>
          {Array.from({ length: next.attempts + 1 }, (_, makes) => (
            <Button key={makes} className="h-14 px-0 font-score text-3xl" variant={pressure && !makes ? 'outline' : 'default'}
              aria-label={pressure ? undefined : makes + ' made'} onClick={() => save({ ...next, makes })}>
              {pressure ? (makes ? 'Made' : 'Missed') : makes}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function GameResult({ session, practiceFetch }: { session: PracticeSession; practiceFetch: PracticeFetch }) {
  const { mode, rulesVersion, gamePoints } = session;
  const [best, setBest] = useState<number | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await practiceFetch('/api/practice/stats?mode=' + mode + '&period=all', { signal, cache: 'no-store' });
        if (!response.ok) throw response;
        const { bests }: PracticeStats = await response.json();
        const score = bests.find(row => row.mode === mode && row.rulesVersion === rulesVersion);
        if (!signal.aborted) setBest(score?.gamePoints ?? null);
      } catch {
        if (!signal.aborted) setBest(null);
      }
    }
    void load();
    return () => controller.abort();
  }, [mode, rulesVersion, practiceFetch]);

  return (
    <div role="status" className="rounded-lg bg-muted p-4 text-center">
      <p className="font-score text-4xl font-bold">{gamePoints} pts</p>
      {best === undefined ? 'Checking personal best…' : best === null ? 'Personal best unavailable' :
        <p>Personal best · {best} pts · Rules v{rulesVersion}</p>}
    </div>
  );
}
