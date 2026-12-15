import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MfaGate } from '../mfa-gate';

const mfa = {
  getAuthenticatorAssuranceLevel: jest.fn(),
  listFactors: jest.fn(),
  unenroll: jest.fn(),
  enroll: jest.fn(),
  challengeAndVerify: jest.fn(),
};
const signOut = jest.fn();
jest.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { mfa, signOut } }) }));

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

function factors(all: { id: string; status: 'verified' | 'unverified'; factor_type?: string }[]) {
  const withType = all.map((f) => ({ factor_type: 'totp', ...f }));
  return {
    data: { all: withType, totp: withType.filter((f) => f.status === 'verified' && f.factor_type === 'totp'), phone: [] },
    error: null,
  };
}

type Access = { isSiteAdmin: boolean; aal2: boolean };
let accessQueue: Access[];
let fetchMock: jest.Mock;

/** Each /access call takes the next queued answer; the last one repeats. */
function serverAccess(...answers: Access[]) {
  accessQueue = answers;
}

beforeEach(() => {
  jest.clearAllMocks();
  // Local AAL is never consulted; a stale client may still claim AAL2.
  mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: 'aal2' }, error: null });
  signOut.mockResolvedValue({ error: null });
  serverAccess({ isSiteAdmin: true, aal2: false });
  fetchMock = jest.fn((url: string) => {
    if (!url.startsWith('/api/site-admin/access')) return Promise.reject(new Error(`unexpected ${url}`));
    const body = accessQueue.length > 1 ? accessQueue.shift() : accessQueue[0];
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

function renderGate(props: { requireCode?: boolean } = {}) {
  const onVerified = jest.fn();
  const onDenied = jest.fn();
  render(<MfaGate onVerified={onVerified} onDenied={onDenied} {...props} />);
  return { onVerified, onDenied };
}

it('skips the challenge only when the server confirms AAL2', async () => {
  serverAccess({ isSiteAdmin: true, aal2: true });
  const { onVerified } = renderGate();
  await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
  expect(mfa.listFactors).not.toHaveBeenCalled();
});

it('never skips on a stale local AAL2 the server rejects, and offers setup when no TOTP is verified', async () => {
  mfa.listFactors.mockResolvedValue(factors([]));
  const { onVerified } = renderGate();
  expect(await screen.findByRole('button', { name: 'Set up authenticator' })).toBeInTheDocument();
  expect(onVerified).not.toHaveBeenCalled();
  expect(mfa.enroll).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('asks for a code after the server rejected the session even if access now reads AAL2', async () => {
  serverAccess({ isSiteAdmin: true, aal2: true });
  mfa.listFactors.mockResolvedValue(factors([{ id: 'f-1', status: 'verified' }]));
  const { onVerified } = renderGate({ requireCode: true });
  expect(await screen.findByLabelText('6-digit code')).toBeInTheDocument();
  expect(onVerified).not.toHaveBeenCalled();
});

it('stops at sign-in-again instead of looping when the server still rejects a verified code', async () => {
  mfa.listFactors.mockResolvedValue(factors([{ id: 'f-1', status: 'verified' }]));
  mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
  const { onVerified } = renderGate({ requireCode: true });

  fireEvent.change(await screen.findByLabelText('6-digit code'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

  await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  expect(onVerified).not.toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('hands non-admins back without MFA setup', async () => {
  serverAccess({ isSiteAdmin: false, aal2: false });
  const { onDenied, onVerified } = renderGate();
  await waitFor(() => expect(onDenied).toHaveBeenCalledTimes(1));
  expect(onVerified).not.toHaveBeenCalled();
  expect(mfa.listFactors).not.toHaveBeenCalled();
});

it('challenges a verified factor and only continues after a real, server-confirmed verification', async () => {
  serverAccess({ isSiteAdmin: true, aal2: false }, { isSiteAdmin: true, aal2: true });
  mfa.listFactors.mockResolvedValue(factors([{ id: 'f-1', status: 'verified' }]));
  mfa.challengeAndVerify
    .mockResolvedValueOnce({ data: null, error: { status: 422 } })
    .mockResolvedValueOnce({ data: {}, error: null });
  const { onVerified } = renderGate();

  const input = await screen.findByLabelText('6-digit code');
  fireEvent.change(input, { target: { value: '12a34 56' } });
  expect(input).toHaveValue('123456');
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("That code didn't work");
  expect(onVerified).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
  expect(mfa.challengeAndVerify).toHaveBeenLastCalledWith({ factorId: 'f-1', code: '654321' });
  expect(mfa.enroll).not.toHaveBeenCalled();
});

it('enrolls once, clears only stale unverified factors and hides the setup key by default', async () => {
  mfa.listFactors.mockResolvedValue(
    factors([
      { id: 'stale', status: 'unverified' },
      { id: 'phone', status: 'unverified', factor_type: 'phone' },
    ])
  );
  mfa.unenroll.mockResolvedValue({ data: {}, error: null });
  let resolveEnroll: (value: unknown) => void = () => {};
  mfa.enroll.mockReturnValue(new Promise((resolve) => (resolveEnroll = resolve)));
  mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: null });
  serverAccess({ isSiteAdmin: true, aal2: false }, { isSiteAdmin: true, aal2: true });
  const { onVerified } = renderGate();

  const start = await screen.findByRole('button', { name: 'Set up authenticator' });
  fireEvent.click(start);
  fireEvent.click(start);
  await waitFor(() => expect(mfa.enroll).toHaveBeenCalledTimes(1));
  expect(mfa.unenroll).toHaveBeenCalledTimes(1);
  expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'stale' });

  resolveEnroll({ data: { id: 'new', totp: { qr_code: '<svg></svg>', secret: SECRET, uri: 'otpauth://x' } }, error: null });
  const qr = await screen.findByAltText('QR code for your authenticator app');
  expect(qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml;utf-8,/);
  expect(screen.queryByText(/JBSW/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show key' }));
  expect(screen.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '111222' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
  expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'new', code: '111222' });
  expect(screen.queryByText(/JBSW/)).not.toBeInTheDocument();
});

it('never removes a verified factor found when setup starts', async () => {
  mfa.listFactors
    .mockResolvedValueOnce(factors([]))
    .mockResolvedValueOnce(factors([{ id: 'v', status: 'verified' }]));
  renderGate();
  fireEvent.click(await screen.findByRole('button', { name: 'Set up authenticator' }));
  expect(await screen.findByText('Verify it\'s you')).toBeInTheDocument();
  expect(mfa.unenroll).not.toHaveBeenCalled();
  expect(mfa.enroll).not.toHaveBeenCalled();
});
