'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { PracticeStatsFilter } from '@/lib/types/practice';
import { PracticeStatsView } from '@/components/practice/stats';
import { PracticeHistory } from '@/components/practice/history';
import Link from 'next/link';
import { Target, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { WorkoutActions, WorkoutSets } from '@/components/practice/workout-actions';
import { FreeRecorder } from '@/components/practice/free-recorder';
import { usePractice } from '@/lib/hooks/use-practice';
import { FREE_SET_LIMIT } from '@/lib/utils/practice-rules';

export default function PracticePage() {
  const [filter, setFilter] = useState<PracticeStatsFilter>({ mode: 'free', period: '30d' });
  const [deleting, setDeleting] = useState(false);
  const { clearRemoved, session, active, signedOut, status, busy, failed, waiting, conflict, dismiss, retry, start, resume, record } = usePractice();
  const pending = failed?.action === 'append' ? failed : conflict;
  const sets = session?.sets ?? [];
  const last = sets.at(-1);
  const makes = sets.reduce((sum, set) => sum + set.makes, 0);
  const attempts = sets.reduce((sum, set) => sum + set.attempts, 0);

  if (signedOut) return (
    <div className="mx-auto max-w-xl p-6">
      <Button asChild><Link href="/auth/login?next=%2Fpractice">Sign in to practice</Link></Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 pt-6 pb-14">
      <h1 className="font-score text-5xl font-bold">Putting practice</h1>
      <Tabs defaultValue="practice" className="space-y-4">
        <TabsList className="grid w-full grid-cols-3" aria-label="Practice views">
          <TabsTrigger value="practice" disabled={deleting}>Practice</TabsTrigger>
          <TabsTrigger value="history" disabled={busy || !!failed || !!conflict}>History</TabsTrigger>
          <TabsTrigger value="stats" disabled={deleting || busy || !!failed || !!conflict}>Stats</TabsTrigger>
        </TabsList>
        <TabsContent value="stats">
          <PracticeStatsView filter={filter} onChange={setFilter} />
        </TabsContent>
        <TabsContent value="history">
          <PracticeHistory onRemoved={clearRemoved} onDeleting={setDeleting} />
        </TabsContent>
        <TabsContent value="practice" forceMount className="space-y-4 data-[state=inactive]:hidden">
          {session !== undefined && (
            <fieldset disabled={busy || !!failed || !!conflict} className="min-w-0 space-y-4 rounded-2xl border bg-card p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold"><Target /> Free practice</h2>
                {session && <span className="font-score text-3xl font-bold tabular-nums">{makes}/{attempts}</span>}
              </div>
              {last && !session?.finishedAt && (
                <div className="flex items-center justify-between rounded-lg bg-muted px-3 text-sm">
                  <span>Last set · {last.makes}/{last.attempts} at {last.distanceFt} ft</span>
                  {active && <Button variant="ghost" onClick={() => record({ action: 'undo' })}><Undo2 /> Undo</Button>}
                </div>
              )}
              {session?.finishedAt ? (
                <>
                  <p className="font-semibold">Workout saved · {(100 * makes / attempts).toFixed(1)}% made</p>
                  <WorkoutSets sets={sets} />
                  <Button className="w-full" size="lg" onClick={start}>Practice again</Button>
                </>
              ) : active && session ? (
                sets.length >= FREE_SET_LIMIT ? <p>100 sets recorded. You’ve reached the workout limit.</p> :
                  <FreeRecorder key={session.id} last={last} save={set => record({ action: 'append', ...set })} />
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    {session ? 'Your workout is saved. Pick up where you left off.' :
                      'Choose a distance and record each set. Only you can see your results.'}
                  </p>
                  <Button size="lg" className="w-full" onClick={session ? resume : start}>{session ? 'Resume' : 'Start'}</Button>
                </>
              )}
              {session && !session.finishedAt && (
                <WorkoutActions sets={sets} canFinish={active && !!last} confirm={action => record({ action })} />
              )}
            </fieldset>
          )}
          <div role="status" className="text-sm text-muted-foreground">
            {status}
            {pending && <p>Pending set · {pending.makes}/{pending.attempts} at {pending.distanceFt} ft</p>}
          </div>
          {conflict && !failed && (
            <div className="space-y-2">
              <p className="text-sm">Compare your entry with the saved workout before adding it again.</p>
              <div className="flex flex-wrap gap-2">
                {session?.id === conflict.id && !session.finishedAt && sets.length < FREE_SET_LIMIT && (
                  <Button onClick={() => {
                    dismiss();
                    record({ action: 'append', distanceFt: conflict.distanceFt, attempts: conflict.attempts, makes: conflict.makes });
                  }}>Add pending set</Button>
                )}
                <Button variant="outline" onClick={dismiss}>Dismiss entry</Button>
              </div>
            </div>
          )}
          {failed && <Button disabled={busy || waiting} onClick={retry}>{failed.action === 'load' ? 'Reload' : 'Retry'}</Button>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
