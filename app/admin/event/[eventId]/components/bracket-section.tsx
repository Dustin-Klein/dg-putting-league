'use client';

import { stageFormat } from '@/lib/brackets/format';
import { useState } from 'react';
import type { Match } from 'brackets-model';
import { Status } from 'brackets-model';
import type { Team } from '@/lib/types/team';
import { BracketView, MatchScoringDialog, LaneManagement, AdvanceTeamDialog } from '../bracket/components';
import { PayoutsDisplay } from './payouts-display';
import { useRequiredEventBracket } from './event-bracket-context';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RefreshCw, Maximize2, Settings, Pencil, MapPin, DollarSign, Eraser, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import Link from 'next/link';
import type { EventWithDetails } from '@/lib/types/event';
import { MissedPlayerMenu } from './missed-player';
import { HelpLink } from '@/components/guide/help-link';

interface MatchWithTeamInfo extends Match {
  team1?: Team;
  team2?: Team;
  displayNumber?: number;
}

interface BracketSectionProps {
  eventId: string;
  isAdmin?: boolean;
  doubleGrandFinal?: boolean;
  /** For the "Missed a player?" options (admin). */
  event?: EventWithDetails;
  onEventChanged?: () => void;
}

export function BracketSection({
  eventId,
  isAdmin = false,
  doubleGrandFinal: initialDoubleGrandFinal = true,
  event,
  onEventChanged,
}: BracketSectionProps) {
  const { bracketData, loading, error, refresh: refreshBracket } = useRequiredEventBracket();
  const [selectedMatch, setSelectedMatch] = useState<MatchWithTeamInfo | null>(null);
  const [lastDisplayNumber, setLastDisplayNumber] = useState<number | undefined>(undefined);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isLaneDialogOpen, setIsLaneDialogOpen] = useState(false);
  const [isPayoutsDialogOpen, setIsPayoutsDialogOpen] = useState(false);
  const [isEditBracketMode, setIsEditBracketMode] = useState(false);
  const [advanceMatch, setAdvanceMatch] = useState<Match | null>(null);
  const [isAdvanceDialogOpen, setIsAdvanceDialogOpen] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [doubleGrandFinal, setDoubleGrandFinal] = useState(initialDoubleGrandFinal);
  const { toast } = useToast();

  const handleMatchClick = (match: Match, displayNumber?: number) => {
    if (!bracketData) return;
    setLastDisplayNumber(displayNumber);

    const opp1 = match.opponent1 as { id: number | null } | null;
    const opp2 = match.opponent2 as { id: number | null } | null;

    if (
      isEditBracketMode &&
      (match.status === Status.Waiting || match.status === Status.Ready || match.status === Status.Locked ||
       match.status === Status.Completed || match.status === Status.Archived) &&
      bracketData.eventStatus === 'bracket'
    ) {
      setAdvanceMatch(match);
      setIsAdvanceDialogOpen(true);
      return;
    }

    const team1 = opp1?.id
      ? bracketData.participantTeamMap[opp1.id]
      : undefined;
    const team2 = opp2?.id
      ? bracketData.participantTeamMap[opp2.id]
      : undefined;

    setSelectedMatch({ ...match, team1, team2, displayNumber });
    setIsDialogOpen(true);
  };

  const handleScoreSubmit = () => {
    refreshBracket();
  };

  const handleEditCompletedMatchScores = (match: Match) => {
    if (!bracketData) return;

    const opp1 = match.opponent1 as { id: number | null } | null;
    const opp2 = match.opponent2 as { id: number | null } | null;

    const team1 = opp1?.id
      ? bracketData.participantTeamMap[opp1.id]
      : undefined;
    const team2 = opp2?.id
      ? bracketData.participantTeamMap[opp2.id]
      : undefined;

    // Reached from the advance dialog, which was opened by clicking this match.
    setSelectedMatch({ ...match, team1, team2, displayNumber: lastDisplayNumber });
    setIsDialogOpen(true);
  };

  const handleClearPlacements = async () => {
    if (!confirm('Clear all bracket placements? This empties every match slot and permanently deletes every score recorded in this bracket. You will then have to place each team by hand with Advance Team.')) return;

    try {
      setIsClearing(true);
      const response = await fetch(`/api/event/${eventId}/bracket/clear-placements`, {
        method: 'POST',
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to clear placements');
      }

      refreshBracket();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to clear placements');
    } finally {
      setIsClearing(false);
    }
  };

  if (loading && !bracketData) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-8 bg-muted rounded w-48"></div>
        <div className="h-64 bg-muted rounded"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-8">
        <p className="text-muted-foreground">{error}</p>
        <Button onClick={refreshBracket} className="mt-4">
          <RefreshCw className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </div>
    );
  }

  if (!bracketData) {
    return (
      <div className="text-center py-8">
        <p className="text-muted-foreground">No bracket data available</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">
          {bracketData.bracket.stage.name}
        </h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {isAdmin && event && bracketData.eventStatus === 'bracket' && (
            <MissedPlayerMenu event={event} onEventChanged={() => onEventChanged?.()} />
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={refreshBracket}
            disabled={loading}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            asChild
          >
            <Link href={`/admin/event/${eventId}/bracket`}>
              <Maximize2 className="mr-2 h-4 w-4" />
              Full View
            </Link>
          </Button>
          {isAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9">
                  <Settings className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setIsEditBracketMode(true)}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit Bracket
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsLaneDialogOpen(true)}>
                  <MapPin className="mr-2 h-4 w-4" />
                  Edit Lanes
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsPayoutsDialogOpen(true)}>
                  <DollarSign className="mr-2 h-4 w-4" />
                  Edit Payouts
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleClearPlacements}
                  disabled={isClearing}
                  className="text-destructive focus:text-destructive"
                >
                  <Eraser className="mr-2 h-4 w-4" />
                  {isClearing ? 'Clearing...' : 'Clear Placements'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {isEditBracketMode && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-warning/15 border border-warning/25 text-warning rounded-lg px-4 py-2">
          <span className="text-sm font-medium">
            Edit Mode - Click matches to advance/remove teams, edit non-winner score corrections, or reset when winner/progression must change
          </span>
          <HelpLink to="fix-results#fix-a-score">How do I fix a score?</HelpLink>
          <Button
              variant="ghost"
              size="sm"
              className="text-warning hover:text-warning/80"
              onClick={() => setIsEditBracketMode(false)}
            >
              <X className="mr-1 h-4 w-4" />
              Exit Edit Mode
            </Button>
        </div>
      )}

      {isEditBracketMode && stageFormat(bracketData.bracket.stage?.type) === 'double_elimination' && (
        <div className="rounded-lg border p-4 w-fit">
          <div className="flex items-center justify-between gap-8">
            <div className="space-y-0.5">
              <p className="text-sm font-medium">Grand Final Reset</p>
              <p className="text-sm text-muted-foreground">WB champion must lose twice in the grand final</p>
            </div>
            <Switch
              checked={doubleGrandFinal}
              onCheckedChange={async (checked) => {
                setDoubleGrandFinal(checked);
                try {
                  const res = await fetch(`/api/event/${eventId}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ double_grand_final: checked }),
                  });
                  if (!res.ok) {
                    throw new Error('Request failed');
                  }
                  refreshBracket();
                } catch {
                  setDoubleGrandFinal(!checked);
                  toast({
                    title: 'Error',
                    description: 'Failed to update Grand Final Reset. Please try again.',
                  });
                }
              }}
            />
          </div>
        </div>
      )}

      <BracketView
        data={bracketData}
        eventStatus={bracketData.eventStatus}
        onMatchClick={handleMatchClick}
        isEditMode={isEditBracketMode}
      />

      <MatchScoringDialog
        match={selectedMatch}
        displayNumber={selectedMatch?.displayNumber}
        team1={selectedMatch?.team1}
        team2={selectedMatch?.team2}
        eventId={eventId}
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onScoreSubmit={handleScoreSubmit}
        isCorrectionMode={
          bracketData?.eventStatus === 'bracket' &&
          selectedMatch !== null &&
          (selectedMatch.status === Status.Completed || selectedMatch.status === Status.Archived)
        }
        onRequestReset={() => {
          if (!selectedMatch) return;
          setAdvanceMatch(selectedMatch);
          setIsAdvanceDialogOpen(true);
        }}
      />

      <AdvanceTeamDialog
        match={advanceMatch}
        eventId={eventId}
        open={isAdvanceDialogOpen}
        onOpenChange={setIsAdvanceDialogOpen}
        onAdvanceComplete={refreshBracket}
        onEditScores={handleEditCompletedMatchScores}
        participants={bracketData?.bracket.participants ?? []}
        participantTeamMap={bracketData?.participantTeamMap ?? {}}
      />

      <Dialog open={isLaneDialogOpen} onOpenChange={setIsLaneDialogOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Lane Management</DialogTitle>
          </DialogHeader>
          <LaneManagement eventId={eventId} />
        </DialogContent>
      </Dialog>

      <Dialog open={isPayoutsDialogOpen} onOpenChange={setIsPayoutsDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Payouts</DialogTitle>
          </DialogHeader>
          <PayoutsDisplay
            eventId={eventId}
            eventStatus={bracketData?.eventStatus ?? 'bracket'}
            isAdmin={true}
            showHeading={false}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
