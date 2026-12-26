import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import NotFoundPage from './NotFoundPage';

function renderNotFound() {
  return render(
    <MemoryRouter>
      <NotFoundPage />
    </MemoryRouter>,
  );
}

describe('NotFoundPage', () => {
  it('renders the shared header (wordmark nav + theme toggle) and a home link', () => {
    renderNotFound();

    expect(screen.getByRole('heading', { name: 'Nothing here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'QueUp home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Switch to (dark|light) mode/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the directory' })).toHaveAttribute(
      'href',
      '/',
    );
    const brandLink = screen.getByRole('link', { name: /JM360 \(opens in a new tab\)/i });
    expect(brandLink).toHaveAttribute('href', 'https://jm360.in');
    expect(brandLink).toHaveAttribute('target', '_blank');
    expect(brandLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Send feedback' })).toHaveAttribute(
      'href',
      'mailto:queup@jm360.in?subject=QueUp%20Feedback',
    );
  });
});
