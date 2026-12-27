export const PRACTICE_MODES = ['free', 'ladder', 'pressure_18'] as const;
export type PracticeMode = typeof PRACTICE_MODES[number];

export interface PracticeSet {
  distanceFt: number;
  attempts: number;
  makes: number;
}

export interface PracticeUsual {
  distances: PracticeSet[];
}

export interface PracticeSession {
  id: string;
  mode: PracticeMode;
  rulesVersion: number;
  revision: number;
  startedAt: string;
  finishedAt: string | null;
  gamePoints: number | null;
  sets: PracticeSet[];
}

export type PracticeAction =
  | ({ action: 'append' } & PracticeSet)
  | { action: 'undo' }
  | { action: 'finish' };

export interface PracticeSummary extends Pick<PracticeSession, 'id' | 'mode' | 'rulesVersion' | 'revision' | 'gamePoints'> {
  finishedAt: string;
  makes: number;
  attempts: number;
}

export interface PracticeHistoryPage {
  sessions: PracticeSummary[];
  nextCursor: string | null;
}

export type PracticeCursor = Pick<PracticeSummary, 'finishedAt' | 'id'>;

export interface PracticeStatsFilter {
  mode: PracticeMode | 'all';
  period: '30d' | 'all';
}

export interface PracticeTotals {
  sessions: number;
  makes: number;
  attempts: number;
  accuracy: number | null;
}

export interface PracticeAccuracy extends PracticeTotals {
  previous: PracticeTotals | null;
  change: number | null;
}

export interface PracticeStats {
  overall: PracticeAccuracy;
  distances: (PracticeAccuracy & { distanceFt: number })[];
  bests: { mode: Exclude<PracticeMode, 'free'>; rulesVersion: number; gamePoints: number }[];
}
