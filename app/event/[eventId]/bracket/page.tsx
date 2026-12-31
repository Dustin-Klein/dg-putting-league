'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { Match } from 'brackets-model';
import { createClient } from '@/lib/supabase/client';
import { BracketCanvas, BracketLegend, BracketToolbar, BracketView, HideFinishedToggle, LaneBoard, LanesPresentation, SecondChanceToggle, ViewSwitch, MatchResultsDialog, PresentationView, useHideFinished, type BracketCanvasHandle } from '@/app/admin/event/[eventId]/bracket/components';
import type { BracketWithTeams } from '@/lib/types/bracket';
import { Button } from '@/components/ui/button';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { useCoalescedRefresh } from '@/lib/hooks/use-coalesced-refresh';
import { useMyPlayer } from '@/lib/hooks/use-my-player';
import { useLaneBoard } from '@/lib/hooks/use-lane-board';
import { useSecondChance } from '@/lib/hooks/use-second-chance-signup';
import { cn } from '@/lib/utils/utils';

export default function PublicBracketPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const router = useRouter();
  const [eventId, setEventId] = useState<string | null>(null);
  const [bracketData, setBracketData] = useState<BracketWithTeams | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [scale, setScale] = useState(100);
  const canvasRef = useRef<BracketCanvasHandle>(null);
  const [hideFinished, setHideFinished] = useHideFinished();
  const secondChance = useSecondChance(eventId);
  const { player: myPlayer, refresh: refreshMyPlayer } = useMyPlayer();
  const [isPresentationMode, setIsPresentationMode] = useState(false);

  useEffect(() => {
    params.then((p) => setEventId(p.eventId));
  }, [params]);

  const fetchBracket = useCallback(async (signal: AbortSignal) => {
    if (!eventId) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/public/event/${eventId}/bracket`, { signal });

      if (!response.ok) {
        if (response.status === 404) {
          if (!signal.aborted) setError('Bracket not found. The event may not have started bracket play yet.');
        } else {
          const data = await response.json();
          throw new Error(data.error || 'Failed to load bracket');
        }
        return;
      }

      const data = await response.json();
      if (signal.aborted) return;
      setBracketData(data);
      setError(null);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load bracket');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [eventId]);
  const bracketRefresh = useCoalescedRefresh(fetchBracket, eventId);
  // The error screen replaces both views, so changes must reach the bracket for it to recover.
  const lanes = useLaneBoard(eventId, error ? undefined : bracketData?.eventStatus, bracketRefresh);
  const { onChange } = lanes;
  const showLanes = lanes.view === 'lanes';

  useEffect(() => {
    if (eventId) {
      bracketRefresh.refresh();
    }
  }, [eventId, bracketRefresh]);

  useEffect(() => {
    if (!eventId) return;

    const supabase = createClient();

    const channel = supabase
      .channel(`public-bracket-${eventId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'putting_league',
          table: 'bracket_match',
          filter: `event_id=eq.${eventId}`,
        },
        () => {
          onChange();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'putting_league',
          table: 'lanes',
          filter: `event_id=eq.${eventId}`,
        },
        () => { onChange(); }
      )
      // Realtime DELETE events cannot be filtered by event_id.
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'putting_league', table: 'lanes' },
        () => { onChange(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [eventId, onChange]);

  const refreshWithIdentity = (refreshView: () => void) => {
    refreshView();
    refreshMyPlayer();
  };

  const handleMatchClick = (match: Match) => {
    setSelectedMatch(match);
    setIsDialogOpen(true);
  };

  if (loading && !bracketData) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-muted rounded w-48"></div>
          <div className="h-64 bg-muted rounded"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-4"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back
        </Button>
        <div className="text-center py-12">
          <p className="text-muted-foreground">{error}</p>
          <Button onClick={() => refreshWithIdentity(bracketRefresh.refresh)} className="mt-4">
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!bracketData) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-4"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back
        </Button>
        <div className="text-center py-12">
          <p className="text-muted-foreground">No bracket data available</p>
        </div>
      </div>
    );
  }

  const viewSwitch = lanes.available ? <ViewSwitch view={lanes.view} onChange={lanes.setView} /> : undefined;

  if (isPresentationMode && showLanes) {
    return (
      <LanesPresentation
        lanes={lanes}
        stageName={bracketData.bracket.stage.name}
        onExit={() => setIsPresentationMode(false)}
      />
    );
  }

  if (isPresentationMode) {
    return (
      <>
        <PresentationView
          data={bracketData}
          viewSwitch={viewSwitch}
          manualScale={scale / 100}
          hideFinished={hideFinished}
          onToggleHideFinished={() => setHideFinished((prev) => !prev)}
          secondChance={secondChance}
          onMatchClick={handleMatchClick}
          onRefresh={bracketRefresh.refresh}
          isRefreshing={loading}
          onExit={() => setIsPresentationMode(false)}
          readOnly
        />
        {eventId && (
          <MatchResultsDialog
            match={selectedMatch}
            eventId={eventId}
            open={isDialogOpen}
            onOpenChange={setIsDialogOpen}
          />
        )}
      </>
    );
  }

  return (
    <div
      className={cn(
        'mx-auto flex max-w-[1200px] flex-col gap-3 px-4 pt-4 md:gap-5 md:px-6 md:pt-6 md:pb-12',
        // On phones the bracket fills the screen and pans inside it; the lanes scroll with the page.
        showLanes ? 'pb-6' : 'h-[calc(100dvh-65px)] md:h-auto'
      )}
    >
      <BracketToolbar
        title={bracketData.bracket.stage.name}
        view={lanes.view}
        scale={scale}
        onScaleChange={(percent) => canvasRef.current?.setScale(percent)}
        onBack={() => router.back()}
        onRefresh={() => refreshWithIdentity(showLanes ? lanes.refresh : bracketRefresh.refresh)}
        isRefreshing={showLanes ? lanes.isRefreshing : loading}
        onPresent={() => setIsPresentationMode(true)}
        statsHref={eventId ? `/event/${eventId}/stats` : undefined}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {viewSwitch}
        {!showLanes && (
          <>
            <BracketLegend showAdminEdits={false} className={lanes.available ? 'order-last w-full' : undefined} />
            <div className="flex flex-wrap gap-2">
              <SecondChanceToggle secondChance={secondChance} />
              <HideFinishedToggle hideFinished={hideFinished} onToggle={() => setHideFinished((prev) => !prev)} />
            </div>
          </>
        )}
      </div>

      {showLanes ? (
        <LaneBoard
          linkPlayers
          board={lanes.board}
          failed={lanes.failed}
          isRefreshing={lanes.isRefreshing}
          refresh={() => refreshWithIdentity(lanes.refresh)}
          myPlayerId={myPlayer?.id}
        />
      ) : (
        <div className="-mx-4 min-h-0 flex-1 overflow-hidden border-t bg-card md:mx-0 md:flex-none md:rounded-[18px] md:border">
          <BracketCanvas ref={canvasRef} onScaleChange={setScale} className="h-full">
            <BracketView
              data={bracketData}
              eventStatus={bracketData.eventStatus}
              onMatchClick={handleMatchClick}
              readOnly
              hideFinished={hideFinished}
              myPlayerId={myPlayer?.id}
              linkPlayers
            />
          </BracketCanvas>
        </div>
      )}

      {eventId && (
        <MatchResultsDialog
          match={selectedMatch}
          eventId={eventId}
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          linkPlayers
        />
      )}
    </div>
  );
}
