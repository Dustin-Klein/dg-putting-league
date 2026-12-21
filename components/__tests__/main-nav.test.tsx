import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { MainNav } from '../main-nav';

jest.mock('@/components/theme-switcher', () => ({ ThemeSwitcher: () => null }));
jest.mock('@/components/auth-button', () => ({ AuthButton: () => null }));
jest.mock('@/components/mobile-nav', () => ({ MobileNav: () => null }));
jest.mock('@/components/nav-links', () => ({ NavLinks: () => null }));

it('hydrates without an error when a dialog opened first and hid the nav', () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.innerHTML = renderToString(<MainNav />);
  const nav = screen.getByRole('navigation', { name: 'Main' });
  nav.setAttribute('aria-hidden', 'true');
  nav.setAttribute('data-aria-hidden', 'true');

  render(<MainNav />, { container, hydrate: true });

  expect(container.querySelector('nav')).toBe(nav);
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});
