import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SwapOfferBanner from './SwapOfferBanner';

const mocks = vi.hoisted(() => ({
  acceptSwap: vi.fn(),
  declineSwap: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', () => ({
  acceptSwap: mocks.acceptSwap,
  declineSwap: mocks.declineSwap,
}));

const NEWEST_OFFER = {
  requestId: 'sr-1',
  requesterTokenCode: 'A-014',
  position: 10,
  estimatedWaitSec: 720,
  expiresAt: '2026-12-16T12:02:00Z',
};

const SIBLING_OFFER = {
  requestId: 'sr-2',
  requesterTokenCode: 'A-017',
  position: 13,
  estimatedWaitSec: 900,
  expiresAt: '2026-12-16T12:01:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SwapOfferBanner', () => {
  it('renders the newest offer prominently with token codes only', () => {
    render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER]}
        tokenId="token-1"
        onAccepted={vi.fn()}
        onDeclined={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Moves you to Position 10 · ~12 min')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Swap' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
    expect(
      screen.getByText('No personal details are shared — only your ticket number.'),
    ).toBeInTheDocument();
    // Token only — never names, phones, or initials.
    expect(screen.queryByText(/Maya|Patel|\+91|••••/)).not.toBeInTheDocument();
  });

  it('stacks additional offers below the newest', () => {
    render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER, SIBLING_OFFER]}
        tokenId="token-1"
        onAccepted={vi.fn()}
        onDeclined={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText((_, element) => {
        const text = element?.textContent?.replace(/\s+/g, ' ').trim();
        return text === 'Ticket A-017 — Position 13 · ~15 min';
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Swap' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Decline' })).toHaveLength(2);
  });

  it('hides entirely when there are no incoming offers', () => {
    const { container } = render(
      <SwapOfferBanner offers={[]} tokenId="token-1" onAccepted={vi.fn()} onDeclined={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('accepts an offer and reports the new token details', async () => {
    const onAccepted = vi.fn();
    mocks.acceptSwap.mockResolvedValue({
      myNewTokenCode: 'A-014',
      newPosition: 10,
      peerNewPosition: 15,
      newEstimatedWaitSec: 720,
    });

    render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER]}
        tokenId="token-1"
        onAccepted={onAccepted}
        onDeclined={vi.fn()}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Swap' }));

    await waitFor(() => {
      expect(mocks.acceptSwap).toHaveBeenCalledWith('token-1', 'sr-1');
    });
    expect(onAccepted).toHaveBeenCalledWith({
      myNewTokenCode: 'A-014',
      newPosition: 10,
      peerNewPosition: 15,
      newEstimatedWaitSec: 720,
    });
  });

  it('declines an offer and reports the finalized request id', async () => {
    const onDeclined = vi.fn();
    mocks.declineSwap.mockResolvedValue({ ...NEWEST_OFFER, status: 'DECLINED' });

    render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER]}
        tokenId="token-1"
        onAccepted={vi.fn()}
        onDeclined={onDeclined}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    await waitFor(() => {
      expect(mocks.declineSwap).toHaveBeenCalledWith('token-1', 'sr-1');
    });
    expect(onDeclined).toHaveBeenCalledWith('sr-1');
  });

  it('surfaces an accept error and keeps the offer actionable', async () => {
    mocks.acceptSwap.mockRejectedValue(new Error('SWAP_REQUEST_EXPIRED'));

    render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER]}
        tokenId="token-1"
        onAccepted={vi.fn()}
        onDeclined={vi.fn()}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Swap' }));

    expect(await screen.findByText('SWAP_REQUEST_EXPIRED')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();
  });

  it('keeps stacked offers actionable after declining one offer', async () => {
    const onDeclined = vi.fn();
    const onAccepted = vi.fn();
    mocks.declineSwap.mockResolvedValue({ ...NEWEST_OFFER, status: 'DECLINED' });
    mocks.acceptSwap.mockResolvedValue({
      myNewTokenCode: 'A-017',
      newPosition: 13,
      peerNewPosition: 15,
      newEstimatedWaitSec: 900,
    });

    const { rerender } = render(
      <SwapOfferBanner
        offers={[NEWEST_OFFER, SIBLING_OFFER]}
        tokenId="token-1"
        onAccepted={onAccepted}
        onDeclined={onDeclined}
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Decline' })[0]);
    await waitFor(() => expect(onDeclined).toHaveBeenCalledWith('sr-1'));

    rerender(
      <SwapOfferBanner
        offers={[SIBLING_OFFER]}
        tokenId="token-1"
        onAccepted={onAccepted}
        onDeclined={onDeclined}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Swap' }));
    await waitFor(() => expect(mocks.acceptSwap).toHaveBeenCalledWith('token-1', 'sr-2'));
    expect(onAccepted).toHaveBeenCalledTimes(1);
  });
});
