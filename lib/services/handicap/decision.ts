/**
 * The zone decision (plan 06 §6), pure so the simulation script can replay history
 * with it. It returns `demote` whenever the numbers say so; whether a demotion is
 * applied or queued for an admin is the runner's call (`auto_demote_enabled`).
 *
 * Boundaries: `pct > promote_above` moves up, `pct < demote_below` moves down,
 * anything in between (both thresholds included) stays.
 */
import { createHash } from 'node:crypto';
import type {
  HandicapSettings,
  PeriodStats,
  ZoneChangeReason,
  ZoneDecision,
  ZoneDefinition,
} from '@/lib/types/handicap';
import { isEligible, makePct } from './stats';

export interface Decision {
  action: ZoneDecision;
  eligible: boolean;
  stats: PeriodStats;
}

export function decideZoneChange(
  stats: PeriodStats,
  settings: Pick<HandicapSettings, 'min_putts' | 'min_matches' | 'promote_above_pct' | 'demote_below_pct'>,
  zone: number,
  maxZone: number
): Decision {
  const eligible = isEligible(stats, settings);
  if (!eligible || stats.make_pct === null) return { action: 'stay', eligible, stats };
  if (stats.make_pct > settings.promote_above_pct && zone < maxZone) return { action: 'promote', eligible, stats };
  if (stats.make_pct < settings.demote_below_pct && zone > 1) return { action: 'demote', eligible, stats };
  return { action: 'stay', eligible, stats };
}

/** Whether the runner applies a decision, or records it for review (a queued demotion). */
export function appliesAutomatically(
  action: ZoneDecision,
  settings: Pick<HandicapSettings, 'auto_demote_enabled'>
): boolean {
  return action === 'promote' || (action === 'demote' && settings.auto_demote_enabled);
}

/**
 * Suggest a starting zone from shared-distance qualifying putts. Starts from the zone
 * nearest `sharedDistanceFt` (ties pick the closer zone), moves at most one zone farther
 * (`pct > promote_above_pct`) or closer (`pct < demote_below_pct`), and clamps at the
 * nearest and farthest zones. Uses putts made, never points (bonus points do not count).
 */
export function suggestStartingZone(
  puttsMade: number,
  puttsAttempted: number,
  sharedDistanceFt: number,
  zones: readonly ZoneDefinition[],
  thresholds: Pick<HandicapSettings, 'promote_above_pct' | 'demote_below_pct'>
): number | null {
  if (zones.length === 0) return null;
  const pct = makePct(puttsMade, puttsAttempted);
  if (pct === null) return null;

  const ordered = [...zones].sort((a, b) => a.zone - b.zone);
  let nearestIndex = 0;
  let smallestGap = Math.round(Math.abs(ordered[0].distance_ft - sharedDistanceFt) * 100);
  for (let i = 1; i < ordered.length; i++) {
    const gap = Math.round(Math.abs(ordered[i].distance_ft - sharedDistanceFt) * 100);
    if (gap < smallestGap) {
      smallestGap = gap;
      nearestIndex = i;
    }
  }

  if (pct > thresholds.promote_above_pct) {
    return ordered[Math.min(nearestIndex + 1, ordered.length - 1)].zone;
  }
  if (pct < thresholds.demote_below_pct) {
    return ordered[Math.max(nearestIndex - 1, 0)].zone;
  }
  return ordered[nearestIndex].zone;
}

/**
 * Digest of a player's recorded qualifying frames covering frame numbers and putts,
 * so a recorded 0 differs from a missing frame and query order does not matter.
 */
export function startingZoneRevision(
  frames: ReadonlyArray<{ frame_number: number; putts_made: number }>
): string {
  const ordered = [...frames]
    .sort((a, b) => a.frame_number - b.frame_number)
    .map((frame) => [frame.frame_number, frame.putts_made]);
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

/**
 * Decision 7 ("no zone record"): open period is `initial`, no organizer chose it (or it
 * was confirmed at this event), no frame is stamped with it, and no event in `bracket`
 * or `completed` holds a snapshot of it.
 */
export function hasNoZoneRecord(
  record:
    | {
        period: { start_reason: ZoneChangeReason; started_by_user: string | null } | null;
        has_zone_activity: boolean;
      }
    | undefined,
  opts: { confirmedHere?: boolean } = {}
): boolean {
  if (!record) return true;
  if (record.has_zone_activity) return false;
  if (!record.period) return true;
  return (
    record.period.start_reason === 'initial' &&
    (record.period.started_by_user === null || Boolean(opts.confirmedHere))
  );
}
