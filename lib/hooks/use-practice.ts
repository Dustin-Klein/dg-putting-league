import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeAction, PracticeMode, PracticeSession } from '@/lib/types/practice';

type SessionAction = PracticeAction | { action: 'discard' };

type Command =
  | { action: 'load' }
  | { action: 'start'; id: string; mode: PracticeMode }
  | (SessionAction & { id: string; revision: number });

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

  const practiceFetch = useCallback(async (url: string, init: RequestInit) => {
    const response = await fetch(url, init);
    if (!init.signal?.aborted && (response.status === 401 || response.status === 403)) {
      flight.current?.abort();
      setSignedOut(true);
      setSession(undefined);
      setFailed(undefined);
      setConflict(undefined);
    }
    return response;
  }, []);

  const run = useCallback(async (command: Command, retry = false) => {
    if (flight.current) return;
    const controller = flight.current = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setStatus(command.action === 'load' ? 'Loading practice…' : 'Saving…');
    const current = '/api/practice/current';
    async function request(url: string, method = 'GET', body?: object): Promise<PracticeSession | null> {
      const response = await practiceFetch(url, {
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
        const confirmed = retry && await request(path).catch(error => {
          if (error.status === 404 && body.action === 'discard') return null;
          throw error;
        });
        if (confirmed && confirmed.revision !== body.revision) {
          result = confirmed;
          if (!signal.aborted && command.action === 'append') setConflict(command);
          message = 'Session updated. Check the last saved set.';
        } else if (body.action === 'discard') {
          if (confirmed === null) {
            result = await request(current);
            message = 'The discarded session is no longer available.';
          } else {
            result = await request(path, 'DELETE', { revision: body.revision });
            message = 'Session discarded.';
          }
        } else {
          result = await request(path, 'PATCH', body).catch(async error => {
            if (body.action !== 'finish' || error.status !== 409) throw error;
            // The original finish may commit between the retry read and this PATCH.
            const latest = await request(path);
            if (!latest?.finishedAt) throw error;
            return latest;
          });
        }
      }
      if (signal.aborted) return;
      setFailed(undefined);
      setSession(result);
      setActive(command.action !== 'load' && command.action !== 'discard' && !!result && !result.finishedAt);
      setStatus(result?.finishedAt ? 'Session finished.' : message);
    } catch (error) {
      if (signal.aborted) return;
      const response = error as Response;
      if (response.status === 429) {
        const delay = Number(response.headers.get('Retry-After')) || 60;
        setWaiting(true);
        timer.current = window.setTimeout(() => setWaiting(false), delay * 1000);
        setStatus('Too many requests. Please wait before retrying.');
      } else if (response.status === 409 || response.status === 404) {
        setStatus('This session changed. Reload to see the latest version.');
        if (command.action === 'append') setConflict(command);
        setFailed({ action: 'load' });
        return;
      } else {
        setStatus('Could not confirm your practice session. Check your connection and retry.');
      }
      setFailed(command);
    } finally {
      if (!signal.aborted) {
        flight.current = null;
        setBusy(false);
      }
    }
  }, [practiceFetch]);

  useEffect(() => {
    void run({ action: 'load' });
    return () => {
      flight.current?.abort();
      flight.current = null;
      clearTimeout(timer.current);
    };
  }, [run]);

  const clearRemoved = useCallback((id: string) => {
    setSession(previous => previous?.id === id ? null : previous);
    setStatus('');
  }, []);

  return {
    practiceFetch, clearRemoved, session, active, signedOut, status, busy, failed, waiting,
    conflict,
    dismiss: () => setConflict(undefined),
    retry: () => failed && run(failed, true),
    start: (mode: PracticeMode) => run({ action: 'start', id: crypto.randomUUID(), mode }),
    resume: () => setActive(true),
    record: (action: SessionAction) => session && run({ ...action, id: session.id, revision: session.revision }),
  };
}

export type PracticeFetch = ReturnType<typeof usePractice>['practiceFetch'];
