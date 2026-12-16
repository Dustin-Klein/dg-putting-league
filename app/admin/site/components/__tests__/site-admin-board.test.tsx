import { render, screen, within } from '@testing-library/react';
import { SiteAdminNav } from '../site-admin-board';

it('wraps the tabs instead of scrolling, so the current tab is never cut off on a phone', () => {
  render(<SiteAdminNav current="access" />);
  const nav = screen.getByRole('navigation', { name: 'Site admin' });
  expect(nav).not.toHaveClass('overflow-x-auto');
  const list = within(nav).getByRole('list');
  expect(list).toHaveClass('flex-wrap');
  expect(list).not.toHaveClass('min-w-max');
  expect(within(nav).getByRole('link', { name: 'Access & players' })).toHaveAttribute('aria-current', 'page');
});
