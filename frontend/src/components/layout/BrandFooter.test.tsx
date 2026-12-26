import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import BrandFooter, { JM360_FEEDBACK_MAILTO, JM360_SITE_URL } from './BrandFooter';

describe('BrandFooter', () => {
  it('links JM360 to jm360.in in a new tab and Send feedback to queup@jm360.in', () => {
    render(<BrandFooter />);

    const footer = screen.getByRole('contentinfo', { name: 'JM360 company and feedback' });
    expect(footer).toHaveTextContent('Built by JM360');

    const brandLink = screen.getByRole('link', {
      name: /JM360 \(opens in a new tab\)/i,
    });
    expect(brandLink).toHaveAttribute('href', JM360_SITE_URL);
    expect(brandLink).toHaveAttribute('target', '_blank');
    expect(brandLink).toHaveAttribute('rel', 'noopener noreferrer');

    const feedbackLink = screen.getByRole('link', { name: 'Send feedback' });
    expect(feedbackLink).toHaveAttribute('href', JM360_FEEDBACK_MAILTO);
  });

  it('applies the wide alignment modifier when variant is wide', () => {
    render(<BrandFooter variant="wide" />);
    const footer = screen.getByRole('contentinfo', { name: 'JM360 company and feedback' });
    expect(footer.className).toMatch(/wide/);
  });
});
