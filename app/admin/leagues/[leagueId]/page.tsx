import { redirect } from 'next/navigation';
import { EventsContent } from './components/events-content';
import { getEventsByLeagueId } from '@/lib/services/event';
import { getLeague, canManageLeague } from '@/lib/services/league';
import { requireLeagueAdmin } from '@/lib/services/auth';
import { getLeaguePlan } from '@/lib/services/billing/plan';
import { getHandicapSettings } from '@/lib/services/handicap';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export default async function LeagueEventsPage({
  params: paramsPromise,
  searchParams,
}: {
  params: Promise<{ leagueId: string }> | { leagueId: string }
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const params = await Promise.resolve(paramsPromise);
  const leagueId = params.leagueId;

  let access: Awaited<ReturnType<typeof requireLeagueAdmin>>;
  try {
    access = await requireLeagueAdmin(leagueId);
  } catch (error) {
    // Lost membership, an ended site admin grant or a deleted league goes back to the list instead of an error page.
    if (error instanceof ForbiddenError || error instanceof NotFoundError) redirect('/admin/leagues');
    if (error instanceof UnauthorizedError) redirect('/auth/login');
    throw error;
  }
  const { isAdmin, isSiteAdmin } = access;

  let league = null
  try {
    league = await getLeague(leagueId);
  } catch {
    redirect('/admin/leagues');
  }
  if (!league) {
      redirect('/admin/leagues');
  }

  const [eventsWithParticipantCount, canManage, handicapConfig, plan] = await Promise.all([
    getEventsByLeagueId(leagueId),
    canManageLeague(leagueId),
    getHandicapSettings(leagueId),
    getLeaguePlan(leagueId),
  ]);

  return (
    <EventsContent
      league={league}
      events={eventsWithParticipantCount}
      isAdmin={isAdmin}
      canManageAdmins={canManage}
      isSiteAdmin={isSiteAdmin}
      handicap={{
        leagueHandicaps: handicapConfig.settings.enabled,
        zones: handicapConfig.zones,
        default_zone: handicapConfig.settings.default_zone,
      }}
      leagueId={params.leagueId}
      plan={plan}
      initialTab={initialTab((await searchParams).tab, isAdmin, canManage)}
    />
  );
}

function initialTab(tab: string | string[] | undefined, isAdmin: boolean, canManageAdmins: boolean) {
  if (tab === 'handicaps' && isAdmin) return 'handicaps';
  if (tab === 'admins' && canManageAdmins) return 'admins';
  return 'events';
}
