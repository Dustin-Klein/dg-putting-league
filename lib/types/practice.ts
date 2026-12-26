export type PracticeMode = 'free' | 'ladder' | 'pressure_18';

export interface PracticeSet {
  distanceFt: number;
  attempts: number;
  makes: number;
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
