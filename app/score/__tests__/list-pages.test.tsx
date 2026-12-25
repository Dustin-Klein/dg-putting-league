import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MatchesPage from '../matches/page';
import QualificationPage from '../qualification/page';
import PlayerQualificationPage from '../qualification/[eventPlayerId]/page';
import { readScoringSession, rememberScoringSession } from '@/lib/utils/scoring-session';

const router = { push: jest.fn(), replace: jest.fn() };
jest.mock('next/navigation', () => ({
  useRouter: () => router,
  useParams: () => ({ eventPlayerId: 'p1' }),
}));

const event = { id: 'e1', event_date: '2026-12-24', location: 'Club Hall', bracket_frame_count: 5 };
const fetchMock = jest.fn();
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('scoring list pages', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    global.fetch = fetchMock;
    rememberScoringSession({ code: 'MAIN01', location: 'Club Hall', eventDate: '2026-12-24' });
    // A new tab only has the remembered code.
    sessionStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each([
    ['matches', MatchesPage, { mode: 'bracket', event, matches: [], lanes: [] }],
    ['qualification', QualificationPage, { mode: 'qualification', event, players: [] }],
  ])('shows the code on the %s page and forgets it', async (_name, Page, data) => {
    fetchMock.mockResolvedValue(reply(data));
    render(<Page />);

    expect(await screen.findByText('Code MAIN01 · Club Hall · December 24, 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change event' }));

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(readScoringSession()).toBeNull();
  });

  it.each([
    ['matches', MatchesPage, 'Back to Access Code'],
    ['qualification', QualificationPage, 'Back to Access Code'],
    ['player', PlayerQualificationPage, 'Change event'],
  ])('forgets the code from the %s error screen', async (_name, Page, button) => {
    fetchMock.mockResolvedValue(reply({ error: 'Invalid access code' }, 404));
    render(<Page />);

    await userEvent.click(await screen.findByRole('button', { name: button }));

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(readScoringSession()).toBeNull();
  });

  it.each([
    ['matches', MatchesPage, { mode: 'qualification', event, players: [] }, '/score/qualification', 'Loading matches...'],
    ['qualification', QualificationPage, { mode: 'bracket', event, matches: [], lanes: [] }, '/score/matches', 'Loading players...'],
  ])('leaves the %s page when the event is in the other mode', async (_name, Page, data, destination, loading) => {
    fetchMock.mockResolvedValue(reply(data));
    render(<Page />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(destination));
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText(loading)).toBeInTheDocument();
  });

  it.each([
    ['matches', MatchesPage],
    ['qualification', QualificationPage],
    ['player', PlayerQualificationPage],
  ])('replaces the %s page with the code page when no code is remembered', (_name, Page) => {
    localStorage.clear();
    render(<Page />);

    expect(router.replace).toHaveBeenCalledWith('/score');
    expect(router.push).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
