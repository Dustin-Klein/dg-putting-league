'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { KeptTeamsNotice } from '@/components/kept-teams-notice';
import Link from 'next/link';
import { Search, Plus, X, Loader2, UserPlus, Trophy, ChevronUp, ChevronDown, Monitor } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';
import { EventWithDetails } from '@/lib/types/event';
import type { PaymentType } from '@/lib/types/player';
import { format } from 'date-fns';
import { Progress } from '@/components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { offersDefaultPool } from '@/lib/utils/default-pool';
import { eligibleRoster } from '@/lib/utils/roster-check';
import { useCoalescedRefresh } from '@/lib/hooks/use-coalesced-refresh';
import { createClient } from '@/lib/supabase/client';
import { useDebouncedCallback } from 'use-debounce';
import { EntryZoneCell, ZoneLadderChip } from './event-handicap';
import { RemoveUnpaidPlayers } from './remove-unpaid-players';

interface QualificationStatus {
  event_player_id: string;
  frames_completed: number;
  total_frames_required: number;
  total_points: number;
  is_complete: boolean;
}

export function PlayerManagement({
  event,
  isAdmin,
  onPlayersUpdate,
  onRefresh,
}: {
  event: EventWithDetails;
  isAdmin: boolean;
  onPlayersUpdate?: (players: EventWithDetails['players']) => void;
  /** Re-fetches the event, for when this roster turns out to be stale. */
  onRefresh?: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [players, setPlayers] = useState(event.players ?? []);
  const [qualificationStatus, setQualificationStatus] = useState<Record<string, QualificationStatus>>({});
  const isInitialMount = useRef(true);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Keep local state in sync with incoming event data
  useEffect(() => {
    setPlayers(event.players ?? []);
  }, [event.players]);

  // Fetch qualification status function (extracted for reuse)
  const fetchQualificationStatus = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/event/${event.id}/qualification`, { signal });
      if (response.ok) {
        const data = await response.json();
        if (signal.aborted) return;
        const statusMap: Record<string, QualificationStatus> = {};
        for (const player of data.players || []) {
          statusMap[player.event_player_id] = player;
        }
        setQualificationStatus(statusMap);
      }
    } catch (error) {
      if (signal.aborted) return;
      console.error('Failed to fetch qualification status:', error);
    }
  }, [event.id]);
  const qualificationRefresh = useCoalescedRefresh(fetchQualificationStatus, event.id);

  // Initial fetch and realtime subscription for qualification status
  useEffect(() => {
    if (!event.qualification_round_enabled || event.status !== 'pre-bracket') {
      return;
    }

    // Initial fetch
    qualificationRefresh.refresh();

    // Set up realtime subscription for qualification frame updates
    const supabase = createClient();
    const channel = supabase
      .channel(`qualification-${event.id}`)
      .on(
        'postgres_changes',
        {
          event: '*', // INSERT, UPDATE, DELETE
          schema: 'putting_league',
          table: 'qualification_frames',
          filter: `event_id=eq.${event.id}`,
        },
        () => {
          // Refetch qualification status when frames are added/updated (a group save is one refetch)
          qualificationRefresh.request();
        }
      )
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, [event.id, event.qualification_round_enabled, event.status, qualificationRefresh]);

  // Notify parent when players change (skip initial mount)
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onPlayersUpdate?.(players);
  }, [players, onPlayersUpdate]);
  const [filterQuery, setFilterQuery] = useState('');
  const [sortConfig, setSortConfig] = useState<{ column: string; direction: 'asc' | 'desc' } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<{ id: string; name: string; identifier: string }[]>([]);
  const [isAddingPlayer, setIsAddingPlayer] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedPool, setSelectedPool] = useState<'A' | 'B'>('B');
  const formRef = useRef<HTMLFormElement>(null);
  /** Bumped whenever the form opens or closes, so a request from an earlier one leaves it alone. */
  const formSessionRef = useRef(0);

  const showQualificationColumn = event.qualification_round_enabled && event.status === 'pre-bracket';
  const showDefaultPool = offersDefaultPool(event);
  const showZoneColumn = event.handicap_enabled;
  const substitutedOut = useMemo(() => new Set(event.substituted_out_ids), [event.substituted_out_ids]);

  // Roster edits wait for this refresh: its response may predate them and would overwrite them.
  const [refreshing, setRefreshing] = useState(false);
  const refreshStaleRoster = async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } catch (error) {
      console.error('Failed to refresh roster:', error);
    } finally {
      setRefreshing(false);
    }
  };

  /** Add and remove requests still running; they can overlap and outlive the form that sent them. */
  const [pendingRosterEdits, setPendingRosterEdits] = useState(0);

  const unpaidPlayers = useMemo(
    () => eligibleRoster(players, event.substituted_out_ids).filter((player) => player.payment_type === null),
    [players, event.substituted_out_ids]
  );

  const handleSort = (column: string) => {
    setSortConfig(prev => {
      if (prev?.column !== column) return { column, direction: 'asc' };
      if (prev.direction === 'asc') return { column, direction: 'desc' };
      return null;
    });
  };

  const filteredAndSortedPlayers = useMemo(() => {
    let filteredPlayers = players;

    if (filterQuery.trim()) {
      const query = filterQuery.toLowerCase().replace(/^#/, '');
      filteredPlayers = filteredPlayers.filter(eventPlayer =>
        eventPlayer.player.full_name.toLowerCase().includes(query) ||
        (eventPlayer.player.player_number != null && String(eventPlayer.player.player_number).includes(query))
      );
    }

    if (sortConfig) {
      const { column, direction } = sortConfig;
      const dir = direction === 'asc' ? 1 : -1;

      filteredPlayers = [...filteredPlayers].sort((a, b) => {
        switch (column) {
          case 'name':
            return dir * a.player.full_name.localeCompare(b.player.full_name);
          case 'identifier': {
            const aNum = a.player.player_number;
            const bNum = b.player.player_number;
            if (aNum == null && bNum == null) return 0;
            if (aNum == null) return 1;
            if (bNum == null) return -1;
            return dir * (aNum - bNum);
          }
          case 'registered':
            return dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
          case 'paid': {
            const order: Record<string, number> = { unpaid: 0, cash: 1, electronic: 2, waived: 3 };
            const aVal = order[a.payment_type ?? 'unpaid'] ?? 0;
            const bVal = order[b.payment_type ?? 'unpaid'] ?? 0;
            return dir * (aVal - bVal);
          }
          case 'zone': {
            const aZone = a.zone ?? null;
            const bZone = b.zone ?? null;
            if (aZone === null && bZone === null) return 0;
            if (aZone === null) return 1;
            if (bZone === null) return -1;
            return dir * (aZone - bZone || (a.putt_distance_ft ?? 0) - (b.putt_distance_ft ?? 0));
          }
          case 'qualification': {
            const aStatus = qualificationStatus[a.id];
            const bStatus = qualificationStatus[b.id];
            if (!aStatus && !bStatus) return 0;
            if (!aStatus) return 1;
            if (!bStatus) return -1;
            const pointsDiff = aStatus.total_points - bStatus.total_points;
            if (pointsDiff !== 0) return dir * pointsDiff;
            return dir * (aStatus.frames_completed - bStatus.frames_completed);
          }
          default:
            return 0;
        }
      });
    }

    return filteredPlayers;
  }, [players, filterQuery, sortConfig, qualificationStatus]);

  // Handle search input change (debounced to reduce API calls). Each search cancels the
  // previous one, so a slow older response can't replace newer results.
  const searchControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => searchControllerRef.current?.abort(), []);
  const handleSearch = useDebouncedCallback(async (query: string) => {
    searchControllerRef.current?.abort();
    if (!query.trim()) {
      searchControllerRef.current = null;
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    const controller = new AbortController();
    searchControllerRef.current = controller;
    const { signal } = controller;

    try {
      setIsSearching(true);
      const searchParams = new URLSearchParams({
        query,
        excludeEventId: event.id
      });
      const response = await fetch(`/api/players/search?${searchParams.toString()}`, { signal });

      if (!response.ok) {
        throw new Error('Search failed');
      }

      const data = await response.json();
      if (signal.aborted) return;
      // Map the API response to match the expected format
      const mappedResults = (data.results || []).map((player: { id: string; full_name?: string; player_number?: number }) => ({
        id: player.id,
        name: player.full_name || 'Unknown Player',
        identifier: player.player_number ? `#${player.player_number}` : '',
        player_number: player.player_number
      }));
      setSearchResults(mappedResults);
    } catch (error) {
      if (signal.aborted) return;
      console.error('Search error:', error);
      toast({
        title: 'Error',
        description: 'Failed to search for players',
      });
    } finally {
      if (!signal.aborted) setIsSearching(false);
    }
  }, 300);

  // Handle adding a player to the event
  const handleAddPlayer = async (playerId: string) => {
    setPendingRosterEdits((count) => count + 1);
    try {
      const response = await fetch(`/api/event/${event.id}/players/${playerId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const responsePayload = await response.json();

      if (!response.ok) {
        throw new Error(responsePayload.error || 'Failed to add player');
      }
      // Update state with returned event player
      const addedEventPlayer = responsePayload.data;
      if (addedEventPlayer) {
        setPlayers((prev) => [addedEventPlayer, ...prev]);
      }
    } catch (error) {
      console.error('Failed to add player to event');
      toast({
        title: 'Error',
        description: 'Failed to add player to event. Please try again.'
      });
      throw error;
    } finally {
      setPendingRosterEdits((count) => count - 1);
    }
  };

  const showNewPlayerForm = (show: boolean) => {
    formSessionRef.current += 1;
    setIsAddingPlayer(false);
    setSelectedPool('B');
    setShowAddForm(show);
  };

  const leaveNewPlayerForm = () => {
    showNewPlayerForm(false);
    setSearchQuery('');
  };

  // Reset form when dialog is closed
  const handleDialogOpenChange = (open: boolean) => {
    if (!open) {
      setSearchQuery('');
      setSearchResults([]);
      handleSearch('');
      showNewPlayerForm(false);
    }
    setIsDialogOpen(open);
  };

  // Handle creating a new player and adding to the event
  const handleCreatePlayer = async (formData: FormData) => {
    const session = formSessionRef.current;
    setPendingRosterEdits((count) => count + 1);
    try {
      setIsAddingPlayer(true);

      // Convert FormData to JSON
      const playerData = {
        name: formData.get('name')?.toString().trim(),
        email: formData.get('email')?.toString().trim(),
        ...(showDefaultPool && { default_pool: selectedPool }),
      };

      const response = await fetch(`/api/event/${event.id}/players`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(playerData),
      });

      const responseData = await response.json();

      if (!response.ok) {
        throw new Error(responseData.error || 'Failed to create player');
      }

      setPlayers((prev) => [responseData.data, ...prev]);

      if (formSessionRef.current === session) handleDialogOpenChange(false);
    } catch (error) {
      console.error('Failed to create player');
      toast({
        title: 'Error',
        description: 'Failed to create new player. Please try again.',
      });
      throw error; // Re-throw to be caught by the form's onSubmit
    } finally {
      setPendingRosterEdits((count) => count - 1);
      if (formSessionRef.current === session) setIsAddingPlayer(false);
    }
  };

  // Handle removing a player from the event
  const handleRemovePlayer = async (eventPlayer: EventWithDetails['players'][number]) => {
    const eventPlayerId = eventPlayer.id;
    const frames = event.qualification_round_enabled ? ' Their qualification frames are deleted too.' : '';
    const deletes = eventPlayer.counts_toward_payout === false ? 'their payment' : 'their payment and their payout entry';
    const message = substitutedOut.has(eventPlayerId)
      ? `${eventPlayer.player.full_name} was substituted out and already stays out of the draw. Removing them also deletes ${deletes}.${frames} Remove them anyway?`
      : `Are you sure you want to remove this player from the event?${frames}`;
    if (!confirm(message)) {
      return;
    }

    setPendingRosterEdits((count) => count + 1);
    try {
      const response = await fetch(`/api/event/${event.id}/players/${eventPlayerId}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to remove player');
      }

      // Update UI without refresh
      setPlayers((prev) => prev.filter((p) => p.id !== eventPlayerId));
    } catch (error) {
      console.error('Error removing player:', error);
      toast({
        title: 'Error',
        description: 'Failed to remove player from event',
      });
    } finally {
      setPendingRosterEdits((count) => count - 1);
    }
  };

  const [updatingPayment, setUpdatingPayment] = useState<Set<string>>(new Set());

  // Handle changing payment type
  const handlePaymentChange = async (eventPlayerId: string, playerId: string, paymentType: PaymentType | null) => {
    const previousPlayer = players.find(p => p.id === eventPlayerId);
    const previousPaymentType = previousPlayer?.payment_type ?? null;

    // Optimistic update
    setPlayers(prev => prev.map(player =>
      player.id === eventPlayerId
        ? { ...player, payment_type: paymentType }
        : player
    ));
    setUpdatingPayment(prev => new Set(prev).add(eventPlayerId));

    try {
      const response = await fetch(`/api/event/${event.id}/players/${playerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentType })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update payment status');
      }
    } catch (error) {
      console.error('Failed to update payment status', error);
      // Revert on failure
      setPlayers(prev => prev.map(player =>
        player.id === eventPlayerId
          ? { ...player, payment_type: previousPaymentType }
          : player
      ));
      toast({
        title: 'Error',
        description: 'Failed to update payment status. Please try again.'
      });
    } finally {
      setUpdatingPayment(prev => {
        const next = new Set(prev);
        next.delete(eventPlayerId);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {isAdmin && <KeptTeamsNotice event={event} />}
      <div className="flex flex-wrap items-center gap-3">
        <h2 ref={headingRef} tabIndex={-1} className="mr-auto text-2xl font-bold outline-hidden">Players</h2>
        {showZoneColumn && <ZoneLadderChip />}
        {isAdmin && event.status === 'pre-bracket' && (
          <RemoveUnpaidPlayers
            eventId={event.id}
            unpaid={unpaidPlayers}
            deletesFrames={event.qualification_round_enabled}
            disabled={refreshing || pendingRosterEdits > 0 || updatingPayment.size > 0}
            onRemoved={(ids) => {
              const removed = new Set(ids);
              setPlayers((prev) => prev.filter((player) => !removed.has(player.id)));
            }}
            onStale={refreshStaleRoster}
            fallbackFocusRef={headingRef}
          />
        )}
        {isAdmin && event.status === 'pre-bracket' && (
          <Button variant="outline" asChild>
            <Link href={`/admin/event/${event.id}/roster`}>
              <Monitor className="mr-2 h-4 w-4" />
              Show roster
            </Link>
          </Button>
        )}
        {isAdmin && event.status === 'pre-bracket' && (
          <Dialog open={isDialogOpen} onOpenChange={handleDialogOpenChange}>
            <DialogTrigger asChild>
              <Button disabled={refreshing}>
                <UserPlus className="mr-2 h-4 w-4" />
                Add Player
              </Button>
            </DialogTrigger>
            <DialogContent placement="top" className="flex flex-col sm:max-w-[500px]">
              <DialogHeader>
                <DialogTitle>Add Player to Event</DialogTitle>
              </DialogHeader>
              {!showAddForm && (
                <>
                  <div className="relative mt-4">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      placeholder="Search players..."
                      className="pl-10"
                      value={searchQuery}
                      onChange={(e) => {
                        const query = e.target.value;
                        setSearchQuery(query);
                        handleSearch(query);
                      }}
                    />
                    {isSearching && (
                      <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                    )}
                  </div>

                  {searchQuery && !isSearching && searchResults.length === 0 && (
                    <div className="mt-4 p-4 bg-muted/50 rounded-md">
                      <p className="text-sm text-muted-foreground mb-4">
                        No players found. Would you like to add a new player?
                      </p>
                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={() => showNewPlayerForm(true)}
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        Add New Player
                      </Button>
                    </div>
                  )}

                  {searchQuery && !isSearching && searchResults.length > 0 && (
                    <div className="mt-4 flex min-h-0 flex-col gap-2">
                      <div className="min-h-0 max-h-60 overflow-y-auto overscroll-contain space-y-2">
                        {searchResults.map((player) => (
                          <div
                            key={player.id}
                            className="flex items-center justify-between p-3 rounded-md border hover:bg-accent cursor-pointer"
                            onClick={() => {
                              handleAddPlayer(player.id);
                              handleDialogOpenChange(false);
                            }}
                          >
                            <div>
                              <div className="font-medium">{player.name}</div>
                              <div className="text-xs text-muted-foreground">{player.identifier}</div>
                            </div>
                            <Plus className="h-4 w-4 text-muted-foreground" />
                          </div>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        className="w-full"
                        onClick={() => showNewPlayerForm(true)}
                      >
                        <Plus className="mr-2 h-4 w-4" />
                        Add New Player
                      </Button>
                    </div>
                  )}
                </>
              )}
              {showAddForm && (
                <div className="mt-4 bg-card border rounded-lg p-4">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-medium">Add New Player</h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={leaveNewPlayerForm}
                      aria-label="Back to search"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  <form ref={formRef} onSubmit={async (e) => {
                    e.preventDefault();
                    const formData = new FormData(e.currentTarget);
                    const name = formData.get('name')?.toString().trim();
                    const email = formData.get('email')?.toString().trim();

                    // Basic validation
                    if (!name) {
                      toast({
                        title: 'Error',
                        description: 'Name is required',
                      });
                      return;
                    }

                    if (!email) {
                      toast({
                        title: 'Error',
                        description: 'Email is required',
                      });
                      return;
                    }

                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                      toast({
                        title: 'Error',
                        description: 'Please enter a valid email address',
                      });
                      return;
                    }

                    try {
                      await handleCreatePlayer(formData);
                    } catch (error) {
                      console.error('Form submission error:', error);
                    }
                  }} className="space-y-4">
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="name" className="text-sm font-medium mb-1 block">
                          Full Name <span className="text-destructive">*</span>
                        </label>
                        <Input
                          id="name"
                          name="name"
                          placeholder="Player's full name"
                          required
                        />
                      </div>
                      <div>
                        <label htmlFor="email" className="text-sm font-medium mb-1 block">
                          Email <span className="text-destructive">*</span>
                        </label>
                        <Input
                          id="email"
                          name="email"
                          type="email"
                          placeholder="player@example.com"
                          required
                        />
                      </div>
                      {showDefaultPool && (
                        <div>
                          <label htmlFor="pool" className="text-sm font-medium mb-1 block">
                            Default Pool <span className="text-destructive">*</span>
                          </label>
                          <Select value={selectedPool} onValueChange={(value: 'A' | 'B') => setSelectedPool(value)}>
                            <SelectTrigger>
                              <SelectValue placeholder="Select pool" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="A">Pool A</SelectItem>
                              <SelectItem value="B">Pool B</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                    <div className="flex justify-end space-x-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={leaveNewPlayerForm}
                        disabled={isAddingPlayer}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" disabled={isAddingPlayer}>
                        {isAddingPlayer && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Add Player
                      </Button>
                    </div>
                  </form>
                </div>
              )}
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Filter players..."
          className="pl-10"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
        />
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {[
                { column: 'name', label: 'Name' },
                { column: 'identifier', label: 'Player Number' },
                { column: 'registered', label: 'Registered' },
                { column: 'paid', label: 'Paid' },
                ...(showZoneColumn ? [{ column: 'zone', label: 'Zone' }] : []),
              ].map(({ column, label }) => (
                <TableHead
                  key={column}
                  className="cursor-pointer select-none"
                  onClick={() => handleSort(column)}
                >
                  <div className="flex items-center gap-1">
                    {label}
                    {sortConfig?.column === column && (
                      sortConfig.direction === 'asc'
                        ? <ChevronUp className="h-4 w-4" />
                        : <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </TableHead>
              ))}
              {showQualificationColumn && (
                <TableHead
                  className="cursor-pointer select-none"
                  onClick={() => handleSort('qualification')}
                >
                  <div className="flex items-center gap-1">
                    Qualification
                    {sortConfig?.column === 'qualification' && (
                      sortConfig.direction === 'asc'
                        ? <ChevronUp className="h-4 w-4" />
                        : <ChevronDown className="h-4 w-4" />
                    )}
                  </div>
                </TableHead>
              )}
              {isAdmin && event.status === 'pre-bracket' && <TableHead className="w-[100px]">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredAndSortedPlayers.length > 0 ? (
              filteredAndSortedPlayers.map((eventPlayer) => (
                <TableRow key={eventPlayer.id}>
                  <TableCell className="font-medium">
                    {eventPlayer.player.player_number ? (
                      <Link
                        href={`/player/${eventPlayer.player.player_number}`}
                        className="hover:underline"
                      >
                        {eventPlayer.player.full_name}
                      </Link>
                    ) : (
                      eventPlayer.player.full_name
                    )}
                    {substitutedOut.has(eventPlayer.id) && (
                      <Badge variant="secondary" className="mt-1 block w-fit whitespace-nowrap">Substituted out</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {eventPlayer.player.player_number ? `#${eventPlayer.player.player_number}` : 'N/A'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {format(new Date(eventPlayer.created_at), 'MMM d, yyyy')}
                  </TableCell>
                  <TableCell>
                    <div className="relative w-[130px]">
                      <Select
                        value={eventPlayer.payment_type ?? 'unpaid'}
                        onValueChange={(value) => {
                          const paymentType = value === 'unpaid' ? null : value as PaymentType;
                          handlePaymentChange(eventPlayer.id, eventPlayer.player.id, paymentType);
                        }}
                        disabled={!isAdmin || event.status !== 'pre-bracket' || refreshing || updatingPayment.has(eventPlayer.id)}
                      >
                        <SelectTrigger className={`w-[130px] h-8 ${eventPlayer.payment_type ? 'ring-2 ring-success/60' : ''} ${updatingPayment.has(eventPlayer.id) ? 'opacity-50' : ''}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unpaid">Not paid</SelectItem>
                          <SelectItem value="cash">Cash</SelectItem>
                          <SelectItem value="electronic">Electronic</SelectItem>
                          <SelectItem value="waived">Waived</SelectItem>
                        </SelectContent>
                      </Select>
                      {updatingPayment.has(eventPlayer.id) && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground absolute right-7 top-1/2 -translate-y-1/2" />
                      )}
                    </div>
                  </TableCell>
                  {showZoneColumn && (
                    <TableCell>
                      <EntryZoneCell entry={eventPlayer} />
                    </TableCell>
                  )}
                  {showQualificationColumn && (
                    <TableCell>
                      {eventPlayer.payment_type !== null ? (
                        (() => {
                          const status = qualificationStatus[eventPlayer.id];
                          if (!status) {
                            return <span className="text-muted-foreground text-sm">-</span>;
                          }
                          return (
                            <div className="flex items-center gap-2">
                              {status.is_complete ? (
                                <Trophy className="h-4 w-4 text-gold" />
                              ) : null}
                              <div className="flex flex-col gap-1 min-w-[80px]">
                                <div className="flex items-center justify-between text-xs">
                                  <span>{status.frames_completed}/{status.total_frames_required}</span>
                                  <span className="font-score tabular-nums font-medium">{status.total_points}pts</span>
                                </div>
                                <Progress
                                  value={status.total_frames_required > 0 ? (status.frames_completed / status.total_frames_required) * 100 : 0}
                                  className="h-1.5"
                                />
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <span className="text-muted-foreground text-xs">Pay to qualify</span>
                      )}
                    </TableCell>
                  )}
                  {isAdmin && event.status === 'pre-bracket' && (
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemovePlayer(eventPlayer)}
                        disabled={isAddingPlayer || refreshing}
                      >
                        <X className="h-4 w-4" />
                        <span className="sr-only">Remove</span>
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={4 + (showZoneColumn ? 1 : 0) + (showQualificationColumn ? 1 : 0) + (isAdmin && event.status === 'pre-bracket' ? 1 : 0)} className="h-24 text-center">
                  {filterQuery.trim() ? 'No matching players.' : 'No players registered yet.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
