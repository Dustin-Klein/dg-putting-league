import { render, screen } from '@testing-library/react';
import PrivacyPage from '@/app/privacy/page';
import TermsPage from '@/app/terms/page';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';

describe.each([
  ['Privacy Policy', PrivacyPage],
  ['Terms of Service', TermsPage],
])('%s page', (title, Page) => {
  it('shows the title, effective date and contact email', () => {
    const { container } = render(<Page />);

    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText('Effective December 22, 2026')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: LEGAL_CONTACT_EMAIL })) {
      expect(link).toHaveAttribute('href', `mailto:${LEGAL_CONTACT_EMAIL}`);
    }
    expect(container).not.toHaveTextContent(/[$€£]\s?\d|\d\s?(dollars|USD)/i);
  });
});
