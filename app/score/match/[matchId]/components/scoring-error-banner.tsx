import Link from 'next/link';

/** The server's message when another device or an admin has already finished the match. */
const MATCH_COMPLETED_MESSAGE = 'Match is already completed';

export function ScoringErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;

  return (
    <div role="alert" className="rounded-xl bg-destructive/15 p-3 text-sm text-center text-destructive">
      {error}
      {error === MATCH_COMPLETED_MESSAGE && (
        <Link
          href="/score/matches"
          className="mt-1 flex min-h-11 items-center justify-center font-semibold underline underline-offset-4"
        >
          Back to matches
        </Link>
      )}
    </div>
  );
}
