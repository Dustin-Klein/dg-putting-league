import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PlayerLink } from '@/components/player-link';
import { Button } from '@/components/ui/button';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { requireAuthenticatedUser } from '@/lib/services/auth';
import { getMyPlayerState } from '@/lib/services/player-claim';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My player · DG Putting League',
  robots: { index: false, follow: false },
};

async function loadAccount() {
  try {
    const { email } = await requireAuthenticatedUser();
    return { email, ...(await getMyPlayerState()) };
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) redirect('/auth/login?next=%2Fme');
    throw error;
  }
}

export default async function MyPlayerPage() {
  const { email, claim, report } = await loadAccount();
  if (claim) redirect(`/player/${claim.player.player_number}`);
  const reported = report?.status === 'open' ? report.player : null;

  return (
    <div className="mx-auto flex max-w-[880px] flex-col items-start gap-5 px-4 pt-10 pb-14 md:px-6">
      <h1 className="font-score text-5xl leading-none font-bold">My player</h1>
      {email && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Signed in as {email}</p>}
      <p className="max-w-prose text-base text-muted-foreground [overflow-wrap:anywhere]">
        {reported
          ? (
            <>
              You reported that <PlayerLink playerNumber={reported.player_number}>{reported.full_name}</PlayerLink>{' '}
              (#{reported.player_number}) is you. Open the profile to see where that stands.
            </>
          )
          : 'Your account isn’t linked to a player yet. Find your profile and link it from there.'}
      </p>
      <Button asChild>
        {reported
          ? <Link href={`/player/${reported.player_number}`}>View profile</Link>
          : <Link href="/players">Find your profile</Link>}
      </Button>
    </div>
  );
}
