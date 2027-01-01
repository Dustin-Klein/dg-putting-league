import type { QualificationFrame } from '@/lib/repositories/qualification-repository.db';
import type { EventPlayer } from '@/lib/types/player';
import type { PlayerScore } from './event-player-service';

type RankingFrames = Record<string, Pick<QualificationFrame, 'frame_number' | 'points_earned'>[]>;

/** Qualification totals and countback come from the same frames, including partial rounds. */
export function rankQualification(
  players: EventPlayer[],
  framesByPlayer: RankingFrames,
  pooled: boolean
): PlayerScore[] {
  const entries = players.map((entry) => {
    const points: number[] = [];
    let total = 0;
    for (const frame of framesByPlayer[entry.id] ?? []) {
      points[frame.frame_number - 1] = frame.points_earned;
      total += frame.points_earned;
    }
    return { entry, total, points, defaultPool: entry.player.default_pool ?? 'B' };
  });

  entries.sort((a, b) => {
    if (a.total !== b.total) return b.total - a.total;
    for (let i = Math.max(a.points.length, b.points.length) - 1; i >= 0; i--) {
      const difference = (b.points[i] ?? 0) - (a.points[i] ?? 0);
      if (difference) return difference;
    }
    if (pooled && a.defaultPool !== b.defaultPool) return a.defaultPool === 'A' ? -1 : 1;
    return a.entry.created_at.localeCompare(b.entry.created_at) || a.entry.id.localeCompare(b.entry.id);
  });

  return entries.map(({ entry, total, defaultPool }, index) => ({
    eventPlayerId: entry.id,
    playerId: entry.player_id,
    playerName: entry.player.full_name,
    pfaScore: total,
    scoringMethod: 'qualification',
    defaultPool,
    qualificationRank: index + 1,
  }));
}
