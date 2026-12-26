import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeAction, PracticeSession } from '@/lib/types/practice';

type Command =
  | { action: 'load' }
  | { action: 'start'; id: string; mode: 'free' }
  | (PracticeAction & { id: string; revision: number });

export function usePractice() {
  const [session, setSession] = useState<PracticeSession | null>();
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState('Loading practice…');
  const [busy, setBusy] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [failed, setFailed] = useState<Command>();
  const [conflict, setConflict] = useState<Extract<Command, { action: 'append' }>>();
  const [waiting, setWaiting] = useState(false);
  const timer = useRef<number>(undefined);
  const flight = useRef<AbortController | null>(null);

  const run = useCallback(async (command: Command, retry = false) => {
    if (flight.current) return;
    const controller = flight.current = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setStatus(command.action === 'load' ? 'Loading practice…' : 'Saving…');
    const current = '/api/practice/current';
    async function request(url: string, method = 'GET', body?: object): Promise<PracticeSession | null> {
      const response = await fetch(url, {
        signal, method, cache: 'no-store',
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
      if (!response.ok) throw response;
      return response.json();
    }
    try {
      let result;
      let message = 'Saved';
      if (command.action === 'load') {
        result = await request(current);
        message = '';
      } else if (command.action === 'start') {
        const { id, mode } = command;
        result = await request(current, 'POST', { id, mode });
      } else {
        const { id, ...body } = command;
        const path = '/api/practice/sessions/' + id;
        // After a lost response, never apply the same input to a newer revision.
        const confirmed = retry && await request(path);
        if (confirmed && confirmed.revision !== body.revision) {
          result = confirmed;
          if (!signal.aborted && command.action === 'append') setConflict(command);
          message = 'Workout updated. Check the last saved set.';
        } else {
          result = await request(path, 'PATCH', body);
        }
      }
      if (signal.aborted) return;
      setFailed(undefined);
      setSession(result?.finishedAt ? null : result);
      setActive(command.action !== 'load' && !!result && !result.finishedAt);
      setStatus(result?.finishedAt ? 'Workout finished.' : message);
    } catch (error) {
      if (signal.aborted) return;
      const response = error as Response;
      if (response.status === 401 || response.status === 403) {
        setSignedOut(true);
        setSession(undefined);
        return;
      }
      if (response.status === 429) {
        const delay = Number(response.headers.get('Retry-After')) || 60;
        setWaiting(true);
        timer.current = window.setTimeout(() => setWaiting(false), delay * 1000);
        setStatus('Too many requests. Please wait before retrying.');
      } else if (response.status === 409 || response.status === 404) {
        setStatus('This workout changed. Reload the latest practice session.');
        if (command.action === 'append') setConflict(command);
        setFailed({ action: 'load' });
        return;
      } else {
        setStatus('Could not confirm your workout. Check your connection and retry.');
      }
      setFailed(command);
    } finally {
      if (!signal.aborted) {
        flight.current = null;
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    void run({ action: 'load' });
    return () => {
      flight.current?.abort();
      flight.current = null;
      clearTimeout(timer.current);
    };
  }, [run]);

  return {
    session, active, signedOut, status, busy, failed, waiting,
    conflict,
    dismiss: () => setConflict(undefined),
    retry: () => failed && run(failed, true),
    start: () => run({ action: 'start', id: crypto.randomUUID(), mode: 'free' }),
    resume: () => setActive(true),
    record: (action: PracticeAction) => session && run({ ...action, id: session.id, revision: session.revision }),
  };
}
