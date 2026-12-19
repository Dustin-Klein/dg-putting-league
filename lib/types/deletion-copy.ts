export type RestoreConflict =
  | { kind: 'access_code_taken'; eventId: string; label: string }
  | { kind: 'league_name_taken'; name: string; city: string | null }
  | { kind: 'league_missing' | 'main_event_missing'; copy: { id: number; label: string } | null }
  | { kind: 'second_chance_replaced'; leagueId: string }
  | { kind: 'players_missing'; playerIds: string[] }
  | { kind: 'incompatible'; detail: string };

export type Restored = {
  kind: 'event' | 'league';
  targetId: string;
  label: string;
  adminsSkipped: number;
  ownerless: boolean;
  lendLanes: boolean;
};

export type RestoreOptions = { leagueName?: string; accessCodes?: Record<string, string> };
