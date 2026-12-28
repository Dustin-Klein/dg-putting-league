import { render, screen } from '@testing-library/react';
import { SiteFooter } from '../site-footer';

describe('SiteFooter', () => {
  it.each([
    ['Guide', '/guide'],
    ["What's new?", '/whats-new'],
    ['Privacy', '/privacy'],
    ['Terms', '/terms'],
  ])('links %s to %s', (name, href) => {
    render(<SiteFooter />);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
  });

  it('starts with Guide and shows no version', () => {
    render(<SiteFooter />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/^Guide/);
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent(/\d/);
  });
});
