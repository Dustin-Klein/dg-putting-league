/** @jest-environment jsdom */
import {
  forgetScoringCode,
  readScoringSession,
  rememberScoringSession,
  SCORING_SESSION_TTL_MS,
} from '../scoring-session';

const main = { code: 'Main01', location: 'Club Hall', eventDate: '2026-12-24' };
const secondChance = { ...main, code: 'Second01' };

/** What a new tab has: its own empty sessionStorage and the shared localStorage. */
const openNewTab = () => sessionStorage.clear();

describe('scoring session', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reads nothing until a code is remembered', () => {
    expect(readScoringSession()).toBeNull();
  });

  it('gives a new tab the last code, which then stays that tab’s code', () => {
    rememberScoringSession(main);
    openNewTab();
    expect(readScoringSession()).toEqual(main);

    localStorage.clear();
    expect(readScoringSession()).toEqual(main);
  });

  it('expires on the device 12 hours after the code was last remembered', () => {
    rememberScoringSession(main);
    jest.advanceTimersByTime(SCORING_SESSION_TTL_MS - 1);
    rememberScoringSession(main);
    openNewTab();
    jest.advanceTimersByTime(SCORING_SESSION_TTL_MS - 1);
    expect(readScoringSession()).toEqual(main);

    openNewTab();
    jest.advanceTimersByTime(1);
    expect(readScoringSession()).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it.each(['not json', 'null', '"text"', '{}', '{"code":7,"expiresAt":9e15}', '{"code":"abc"}'])(
    'ignores and removes a malformed value: %s',
    (raw) => {
      localStorage.setItem('scoring_session', raw);
      expect(readScoringSession()).toBeNull();
      expect(localStorage).toHaveLength(0);
    }
  );

  it('drops event details it cannot display', () => {
    localStorage.setItem(
      'scoring_session',
      JSON.stringify({ code: 'abc123', location: 5, eventDate: 'soon', expiresAt: Date.now() + 1000 })
    );
    expect(readScoringSession()).toEqual({ code: 'abc123', location: null, eventDate: null });
  });

  it('prefers the tab’s own code over a newer one from another tab', () => {
    rememberScoringSession(main);
    localStorage.setItem(
      'scoring_session',
      JSON.stringify({ ...secondChance, expiresAt: Date.now() + 1000 })
    );
    expect(readScoringSession()).toEqual(main);

    forgetScoringCode('Main01');
    expect(readScoringSession()).toEqual(secondChance);
  });

  it('forgets only the matching code, ignoring case', () => {
    rememberScoringSession(main);
    forgetScoringCode('other');
    expect(readScoringSession()).toEqual(main);

    forgetScoringCode(' MAIN01 ');
    expect(readScoringSession()).toBeNull();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });

  it('does not throw when storage is blocked', () => {
    const blocked = () => { throw new DOMException('Denied', 'SecurityError'); };
    jest.spyOn(window, 'localStorage', 'get').mockImplementation(blocked);
    jest.spyOn(window, 'sessionStorage', 'get').mockImplementation(blocked);

    rememberScoringSession(main);
    forgetScoringCode('Main01');
    expect(readScoringSession()).toBeNull();
  });
});
