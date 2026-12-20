import { render, screen } from '@testing-library/react';
import LoginPage from '../login/page';
import SignUpPage from '../sign-up/page';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }));

describe.each([
  ['login', LoginPage, 'Create an account', '/auth/sign-up'],
  ['sign-up', SignUpPage, 'Login', '/auth/login'],
])('%s page', (_name, Page, link, href) => {
  it.each([
    ['a local path', '/player/184', '?next=%2Fplayer%2F184'],
    ['a missing value', undefined, ''],
    ['an empty value', '', ''],
    ['another site', 'https://evil.example', ''],
    ['a network path', '//evil.example', ''],
    ['a backslash path', '/\\evil', ''],
    ['a repeated parameter', ['/player/184', '/players'], ''],
  ])('passes %s on correctly', async (_label, next, query) => {
    render(await Page({ searchParams: Promise.resolve({ next }) }));
    expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', href + query);
  });
});
