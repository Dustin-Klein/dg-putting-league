import 'server-only';
import type { Tx } from '@/lib/db/tx';
import { getTeamFrameResultsThrough } from '@/lib/repositories/frame-repository.db';
import { getTeamMemberIds } from '@/lib/repositories/team-repository.db';

export async function getRegulation(
  tx: Tx,
  matchId: number,
  teamIds: string[],
  regulationFrames: number,
  throughFrame = regulationFrames
) {
  const playerIds = await getTeamMemberIds(tx, teamIds);
  const results = await getTeamFrameResultsThrough(tx, matchId, throughFrame, teamIds);
  const scored = new Set(results.map((result) => `${result.frame_number}:${result.event_player_id}`));
  const frames = Array.from({ length: regulationFrames }, (_, index) => index + 1);
  const complete =
    teamIds.length === 2 &&
    new Set(teamIds).size === 2 &&
    playerIds.length > 0 &&
    playerIds.every((id) => frames.every((frame) => scored.has(`${frame}:${id}`)));

  function pointsThrough(teamId: string, frame: number) {
    return results.reduce((total, row) =>
      row.team_id === teamId && row.frame_number <= frame ? total + row.points_earned : total, 0);
  }

  return {
    complete,
    tiedThrough: (frame: number) => pointsThrough(teamIds[0], frame) === pointsThrough(teamIds[1], frame),
  };
}
