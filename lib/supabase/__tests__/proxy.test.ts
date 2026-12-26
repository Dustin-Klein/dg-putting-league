import { NextRequest } from 'next/server';
import { updateSession } from '../proxy';
import { REQUEST_ID_HEADER } from '@/lib/utils/request-id';

const mockGetClaims = jest.fn();
jest.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getClaims: mockGetClaims } }),
}));
jest.mock('../../utils/utils', () => ({ hasEnvVars: true }));

beforeEach(() => mockGetClaims.mockResolvedValue({ data: null }));

describe('updateSession request id', () => {
  it('assigns a fresh request id to the request and the response', async () => {
    const request = new NextRequest('http://localhost:3000/', {
      headers: { [REQUEST_ID_HEADER]: 'client-chosen' },
    });

    const response = await updateSession(request);
    const requestId = response.headers.get(REQUEST_ID_HEADER);

    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(request.headers.get(REQUEST_ID_HEADER)).toBe(requestId);
  });

  it('sets the request id on CSRF rejections too', async () => {
    const request = new NextRequest('http://localhost:3000/api/event', {
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'localhost:3000' },
    });

    const response = await updateSession(request);

    expect(response.status).toBe(403);
    expect(response.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });
});

describe('updateSession sign-in redirect', () => {
  it.each([
    ['/me', '/auth/login?next=%2Fme'],
    ['/me?next=/players', '/auth/login?next=%2Fme'],
    ['/admin/leagues', '/auth/login'],
    ['/admin/site?view=access', '/auth/login?view=access'],
    ['/api/me/player', '/auth/login'],
  ])('sends a signed-out visitor from %s to %s', async (path, destination) => {
    const response = await updateSession(new NextRequest(`http://localhost:3000${path}`));
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`http://localhost:3000${destination}`);
  });

  it.each(['/guide', '/guide/scoring', '/whats-new', '/privacy', '/privacy/', '/terms', '/terms/'])('lets a signed-out visitor open %s', async (path) => {
    const response = await updateSession(new NextRequest(`http://localhost:3000${path}`));
    expect(response.headers.get('location')).toBeNull();
  });

  it('does not treat paths that only start with "guide" as the guide', async () => {
    const response = await updateSession(new NextRequest('http://localhost:3000/guidebook'));
    expect(response.headers.get('location')).toBe('http://localhost:3000/auth/login');
  });

  it.each(['/privacy-admin', '/privacy/x', '/terms/x'])('still redirects a signed-out visitor from %s', async (path) => {
    const response = await updateSession(new NextRequest(`http://localhost:3000${path}`));
    expect(response.status).toBe(307);
  });

  it('lets a signed-in visitor open /me', async () => {
    mockGetClaims.mockResolvedValue({ data: { claims: { sub: 'user-1' } } });
    const response = await updateSession(new NextRequest('http://localhost:3000/me'));
    expect(response.headers.get('location')).toBeNull();
  });
});

describe('Stripe webhook without an Origin or session', () => {
  it('forwards the POST with its request id without checking the session', async () => {
    mockGetClaims.mockClear();
    const request = new NextRequest('http://localhost:3000/api/billing/webhook', { method: 'POST' });
    const response = await updateSession(request);

    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
    expect(request.headers.get(REQUEST_ID_HEADER)).toBe(response.headers.get(REQUEST_ID_HEADER));
    expect(mockGetClaims).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/api/billing/webhook', 307],
    ['PUT', '/api/billing/webhook', 403],
    ['POST', '/api/billing/webhook/x', 403],
    ['POST', '/api/billing/webhook/', 403],
    ['POST', '/api/billing/checkout', 403],
  ])('still blocks %s %s', async (method, path, status) => {
    const response = await updateSession(new NextRequest(`http://localhost:3000${path}`, { method }));
    expect(response.status).toBe(status);
  });
});
