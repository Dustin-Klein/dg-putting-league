import { render, screen } from '@testing-library/react';
import PrivacyPage from '@/app/privacy/page';
import TermsPage from '@/app/terms/page';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';

describe.each([
  ['Privacy Policy', PrivacyPage, 'December 25, 2026'],
  ['Terms of Service', TermsPage, 'December 21, 2026'],
])('%s page', (title, Page, date) => {
  it('shows the title, effective date and contact email', () => {
    render(<Page />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText('Effective ' + date)).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: LEGAL_CONTACT_EMAIL })) {
      expect(link).toHaveAttribute('href', `mailto:${LEGAL_CONTACT_EMAIL}`);
    }
  });
});
