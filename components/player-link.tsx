'use client';

import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils/utils';

export interface LinkablePlayer {
  name: string;
  player_number?: number | null;
}

interface PlayerLinkProps {
  playerNumber?: number | null;
  className?: string;
  children: ReactNode;
}

/** A player's name, linked to their page when they have a player number. */
export function PlayerLink({ playerNumber, className, children }: PlayerLinkProps) {
  if (playerNumber == null) return <>{children}</>;
  return (
    <Link
      href={`/player/${playerNumber}`}
      // A bracket can show hundreds of names at once.
      prefetch={false}
      draggable={false}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        className
      )}
    >
      {children}
    </Link>
  );
}

export function PlayerNames({ players, linkClassName }: { players: LinkablePlayer[]; linkClassName?: string }) {
  return players.map((player, index) => (
    <Fragment key={index}>
      {index > 0 && ' & '}
      <PlayerLink playerNumber={player.player_number} className={linkClassName}>{player.name}</PlayerLink>
    </Fragment>
  ));
}
