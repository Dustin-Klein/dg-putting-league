import {
  SESSION_ENDED_MESSAGE,
  SiteAdminApiError,
  correctionValues,
  isAccessFailure,
  siteAdminFetch,
} from '../site-admin-api';
import { writeErrorOf } from '../oversight-shared';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }));

function respond(response: Omit<Partial<Response>, 'body'> & { body?: unknown }) {
  const { body, ...rest } = response;
  global.fetch = jest.fn().mockResolvedValue({
    ok: (rest.status ?? 200) < 400,
    status: 200,
    redirected: false,
    type: 'basic',
    json: () => (body === undefined ? Promise.reject(new SyntaxError('Unexpected token <')) : Promise.resolve(body)),
    ...rest,
  }) as unknown as typeof fetch;
}

async function failure(): Promise<SiteAdminApiError> {
  const error = await siteAdminFetch('/api/site-admin').then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(SiteAdminApiError);
  return error as SiteAdminApiError;
}

describe('siteAdminFetch', () => {
  it('does not follow the sign-in redirect and reports a lost session', async () => {
    respond({ type: 'opaqueredirect', status: 0, ok: false });
    const error = await failure();
    expect(error.status).toBe(401);
    expect(error.message).toBe(SESSION_ENDED_MESSAGE);
    expect(isAccessFailure(error)).toBe(true);
    expect((global.fetch as jest.Mock).mock.calls[0][1]).toMatchObject({ redirect: 'manual', cache: 'no-store' });
  });

  it('rejects a followed redirect to the sign-in page', async () => {
    respond({ redirected: true });
    expect((await failure()).status).toBe(401);
  });

  it('does not treat a 200 non-JSON page as success', async () => {
    respond({ status: 200 });
    const error = await failure();
    expect(error.status).toBe(0);
    expect(isAccessFailure(error)).toBe(false);
  });

  it('treats 404 as a missing record, not lost access', async () => {
    respond({ status: 404, ok: false, body: { error: 'Player not found' } });
    const error = await failure();
    expect(error.message).toBe('Player not found');
    expect(isAccessFailure(error)).toBe(false);
  });

  it('treats 403 as an access failure', async () => {
    respond({ status: 403, ok: false, body: { error: 'Forbidden' } });
    expect(isAccessFailure(await failure())).toBe(true);
  });

  it('carries conflict details, and only offers a reload without them', async () => {
    const details = [{ kind: 'league_name_taken', name: 'Chains', city: null }];
    respond({ status: 409, ok: false, body: { error: 'Cannot restore this copy', details } });
    const fixable = await failure();
    expect(fixable.details).toEqual(details);
    expect(writeErrorOf(fixable, 'item').stale).toBe(false);

    respond({ status: 409, ok: false, body: { error: 'Already restored' } });
    const stale = await failure();
    expect(stale.details).toBeUndefined();
    expect(writeErrorOf(stale, 'item')).toEqual({ message: 'Already restored', stale: true });
  });
});

describe('correctionValues', () => {
  const legacy = { full_name: '  @Old Name  ', nickname: '' };

  it('sends untouched legacy values back exactly and does not validate them', () => {
    const next = correctionValues(legacy, { full_name: legacy.full_name, nickname: '' });
    expect(next).toMatchObject({
      full_name: '  @Old Name  ',
      nickname: '',
      fullNameChanged: false,
      nicknameChanged: false,
      fullNameError: null,
      nicknameError: null,
    });
  });

  it('keeps a null nickname null when untouched or cleared back to blank', () => {
    const player = { full_name: 'Pat', nickname: null };
    expect(correctionValues(player, { full_name: 'Pat Lee', nickname: '' }).nickname).toBeNull();
    expect(correctionValues(player, { full_name: 'Pat', nickname: '   ' })).toMatchObject({
      nickname: null,
      nicknameChanged: false,
    });
  });

  it('trims and validates only the edited field', () => {
    const next = correctionValues(legacy, { full_name: legacy.full_name, nickname: ' Ace ' });
    expect(next).toMatchObject({
      full_name: '  @Old Name  ',
      nickname: 'Ace',
      fullNameError: null,
      nicknameError: null,
    });
    expect(correctionValues(legacy, { full_name: ' New Name ', nickname: '' })).toMatchObject({
      full_name: 'New Name',
      nickname: '',
      fullNameError: null,
    });
  });

  it('flags invalid edits', () => {
    expect(correctionValues(legacy, { full_name: '@new', nickname: '' }).fullNameError).toMatch(/@/);
    expect(correctionValues(legacy, { full_name: '   ', nickname: '' }).fullNameError).toMatch(/required/);
    expect(correctionValues(legacy, { full_name: 'x'.repeat(121), nickname: '' }).fullNameError).toMatch(/120/);
    expect(correctionValues(legacy, { full_name: legacy.full_name, nickname: '@ace' }).nicknameError).toMatch(/@/);
  });

  it('clearing a legacy whitespace nickname sends null', () => {
    const next = correctionValues({ full_name: 'Pat', nickname: '  ' }, { full_name: 'Pat', nickname: '' });
    expect(next).toMatchObject({ nickname: null, nicknameChanged: true, nicknameError: null });
  });
});
