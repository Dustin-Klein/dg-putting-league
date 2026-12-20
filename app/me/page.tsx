import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ForbiddenError, UnauthorizedError } from '@/lib/errors';
import { requireAuthenticatedUser } from '@/lib/services/auth';
import { getMyPlayerClaim } from '@/lib/services/player-claim';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My player · DG Putting League',
  robots: { index: false, follow: false },
};

async function loadAccount() {
  try {
    const { email } = await requireAuthenticatedUser();
    return { email, claim: await getMyPlayerClaim() };
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) redirect('/auth/login?next=%2Fme');
    throw error;
  }
}

export default async function MyPlayerPage() {
  const { email, claim } = await loadAccount();
  if (claim?.status === 'approved') redirect(`/player/${claim.player.player_number}`);
  const pending = claim?.status === 'pending' ? claim.player : null;

  return (
    <div className="mx-auto flex max-w-[880px] flex-col items-start gap-5 px-4 pt-10 pb-14 md:px-6">
      <h1 className="font-score text-5xl leading-none font-bold">My player</h1>
      {email && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Signed in as {email}</p>}
      <p className="max-w-prose text-base text-muted-foreground [overflow-wrap:anywhere]">
        {pending
          ? `You asked to link ${pending.full_name} (#${pending.player_number}) to your account. A site admin still needs to confirm this is you.`
          : 'Your account isn’t linked to a player yet. Find your profile and ask to link it from there.'}
      </p>
      <Button asChild>
        {pending
          ? <Link href={`/player/${pending.player_number}`}>View profile</Link>
          : <Link href="/players">Find your profile</Link>}
      </Button>
    </div>
  );
}
