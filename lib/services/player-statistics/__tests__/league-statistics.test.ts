jest.mock('@/lib/services/auth', () => ({
  authorizePublicRead: () => ({ pg: {} }),
  getViewer: () => null,
}));

jest.mock('@/lib/repositories/player-statistics-repository.db', () => ({
  getPlayerByNumber: () => ({ id: 'player' }),
  getPlayerParticipations: jest.fn(),
  getCompletedProfileData: jest.fn(),
}));

import * as repo from '@/lib/repositories/player-statistics-repository.db';
import { getPlayerProfile } from '..';

function event(leagueId: string, eventDate: string, eventStatus = 'completed') {
  const eventId = leagueId + eventDate;
  return {
    leagueId, leagueName: leagueId, eventId, eventPlayerId: eventId,
    eventStatus, eventDate, puttCountsReliable: true,
  };
}

it('orders current leagues first, then completed dates descending and names ascending', async () => {
  (repo.getPlayerParticipations as jest.Mock).mockResolvedValue({
    participations: [
      event('Old', '2024-12-31'), // 121 days ago
      event('Live', '2025-05-01', 'bracket'),
      event('Returning', '2024-02-01'),
      event('Returning', '2025-05-01', 'pre-bracket'),
      event('Boundary', '2025-01-01'),
      event('Z', '2025-01-02'), // 119 days ago
      event('A', '2025-01-02'),
      event('A', '2023-01-01'),
    ],
    teamInfoMap: new Map(),
  });
  (repo.getCompletedProfileData as jest.Mock).mockResolvedValue({
    placements: [], frameResults: [], matchRecordsByTeam: new Map(),
  });

  const { leagues } = await getPlayerProfile(1, '2025-05-01');
  expect(leagues).toMatchObject([
    { leagueId: 'A', isCurrent: true, firstEventDate: '2023-01-01', latestEventDate: '2025-01-02' },
    { leagueId: 'Z', isCurrent: true },
    { leagueId: 'Boundary', isCurrent: true },
    { leagueId: 'Returning', isCurrent: true, latestEventDate: '2024-02-01', eventsPlayed: 1 },
    { leagueId: 'Live', isCurrent: true, firstEventDate: null, latestEventDate: null, eventsPlayed: 0 },
    { leagueId: 'Old', isCurrent: false },
  ]);
});

it('counts finishes, perfect matches and qualifying reliable distances within each league', async () => {
  const a = event('A', '2025-04-30');
  const b = event('B', '2025-04-29');
  const legacy = { ...event('B', '2025-04-28'), puttCountsReliable: false };
  const participations = [a, b, legacy];
  (repo.getPlayerParticipations as jest.Mock).mockResolvedValue({
    participations,
    teamInfoMap: new Map(participations.map(p => [p.eventPlayerId, { teamId: 'team' }])),
  });
  const frames = (entry: typeof a, count: number, bracketMatchId: number, puttsMade: number) =>
    Array(count).fill({
      eventPlayerId: entry.eventPlayerId, distanceFt: 20, bracketMatchId, puttsMade, pointsEarned: 3,
    });
  (repo.getCompletedProfileData as jest.Mock).mockResolvedValue({
    placements: participations.map(({ eventId }, i) => ({
      eventId, teamId: 'team', placement: [1, 3, 4][i],
    })),
    frameResults: [...frames(a, 10, 1, 3), ...frames(b, 9, 2, 2), ...frames(legacy, 1, 3, 2)],
    matchRecordsByTeam: new Map(),
  });

  const profile = await getPlayerProfile(1, '2025-05-01');
  expect(profile.leagues).toMatchObject([
    {
      leagueId: 'A', firstPlaceFinishes: 1, topThreeFinishes: 1, perfectMatches: 1,
      makeRateByDistance: [{ distanceFt: 20, puttsMade: 30, puttsAttempted: 30 }],
    },
    {
      leagueId: 'B', firstPlaceFinishes: 0, topThreeFinishes: 1, perfectMatches: 0,
      makeRateByDistance: [],
    },
  ]);
  expect(profile.statistics).toMatchObject({
    firstPlaceFinishes: 1, topThreeFinishes: 2, perfectMatches: 1,
  });
  expect(profile.makeRateByDistance).toEqual([{ distanceFt: 20, puttsMade: 48, puttsAttempted: 57 }]);
});
