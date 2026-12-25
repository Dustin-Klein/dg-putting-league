import { render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { PresentationLegend, PresentationOverlay } from '../presentation-overlay';

const baseProps = {
  stageName: 'Bracket',
  scale: 1,
  isAutoScale: true,
  onToggleAutoScale: jest.fn(),
  onRefresh: jest.fn(),
  onExit: jest.fn(),
  hideFinished: false,
  onToggleHideFinished: jest.fn(),
};

describe('PresentationOverlay', () => {
  it('leaves the bracket key to PresentationLegend so it cannot cover matches', () => {
    render(<PresentationOverlay {...baseProps} accessCode="ABC123" />);

    expect(screen.queryByText('Playing')).not.toBeInTheDocument();
  });

  it('shows the bracket key without the admin correction hint', () => {
    render(<PresentationLegend />);

    expect(screen.getByText('Playing')).toBeInTheDocument();
    expect(screen.getByText('On deck')).toBeInTheDocument();
    expect(screen.queryByText(/click to correct/i)).not.toBeInTheDocument();
  });

  it('renders a QR code that links to scoring with the access code', () => {
    const { container } = render(<PresentationOverlay {...baseProps} accessCode="AB C1" />);

    expect(screen.getByRole('img', { name: 'Scan to keep score' })).toBeInTheDocument();
    expect(screen.getByText('AB C1')).toBeInTheDocument();
    expect(container.querySelector('svg[aria-label="Scan to keep score"] path')).not.toBeNull();
  });

  it('shows the address of the site it runs on', () => {
    render(<PresentationOverlay {...baseProps} accessCode="ABC123" />);

    expect(screen.getByText(`${window.location.host}/score`)).toBeInTheDocument();
  });

  it('adds the address after hydration without a mismatch', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const overlay = <PresentationOverlay {...baseProps} accessCode="ABC123" />;
    const container = document.createElement('div');
    document.body.appendChild(container);
    container.innerHTML = renderToString(overlay);
    expect(container).not.toHaveTextContent(window.location.host);

    render(overlay, { container, hydrate: true });

    expect(container).toHaveTextContent(`${window.location.host}/score`);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('leaves out the bracket controls it is not given', () => {
    render(<PresentationOverlay stageName="Bracket" onRefresh={jest.fn()} onExit={jest.fn()} viewSwitch={<button>Lanes</button>} />);

    expect(screen.getAllByRole('button').map((button) => button.textContent || button.getAttribute('aria-label'))).toEqual([
      'Lanes', 'Refresh', 'Exit presentation mode', 'Exit (Esc)',
    ]);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('omits the score panel and QR code without an access code', () => {
    render(<PresentationOverlay {...baseProps} />);

    expect(screen.queryByRole('img', { name: 'Scan to keep score' })).not.toBeInTheDocument();
    expect(screen.queryByText(/submit scores at/i)).not.toBeInTheDocument();
  });
});
