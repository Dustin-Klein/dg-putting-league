import { render, screen, within } from '@testing-library/react';
import { changelog } from '@/lib/changelog';
import WhatsNewPage from '../page';

jest.mock('@/lib/changelog', () => ({
  changelog: [
    { date: '2026-12-27', sections: [{ title: 'New', items: ['Dated change'] }] },
    { version: '0.12.2', date: '2026-12-27', sections: [{ title: 'New', items: ['Versioned change'] }] },
  ],
}));

const entryOf = (item: string) => screen.getByText(item).closest('section')!;

describe('WhatsNewPage', () => {
  it('heads an entry without a version by its date, shown once', () => {
    render(<WhatsNewPage />);
    const entry = within(entryOf('Dated change'));
    expect(entry.getByRole('heading', { level: 2 })).toHaveTextContent(/^December 27, 2026$/);
    expect(entry.getAllByText('December 27, 2026')).toHaveLength(1);
  });

  it('heads an older entry by its version, with the date beside it', () => {
    render(<WhatsNewPage />);
    const entry = within(entryOf('Versioned change'));
    expect(entry.getByRole('heading', { level: 2 })).toHaveTextContent(/^v0\.12\.2$/);
    expect(entry.getByText('December 27, 2026')).toBeInTheDocument();
  });
});

describe('changelog', () => {
  const { changelog: entries } = jest.requireActual<{ changelog: typeof changelog }>('@/lib/changelog');

  it('has one entry per version, and one per date without a version', () => {
    const keys = entries.map((entry) => entry.version ?? entry.date);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('is newest first', () => {
    const dates = entries.map((entry) => entry.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });
});
