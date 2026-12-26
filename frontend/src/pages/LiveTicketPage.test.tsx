import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/lib/api/schema';
import LiveTicketPage from './LiveTicketPage';

type QueueToken = components['schemas']['QueueToken'];
type QueueSnapshot = components['schemas']['QueueSnapshot'];

const mocks = vi.hoisted(() => ({
  fetchToken: vi.fn(),
  rejoinQueue: vi.fn(),
  leaveQueue: vi.fn(),
  getSwapOptions: vi.fn(),
  requestSwap: vi.fn(),
  getSwapRequest: vi.fn(),
  getSwapOffers: vi.fn(),
  acceptSwap: vi.fn(),
  declineSwap: vi.fn(),
  cancelSwap: vi.fn(),
  useQueueStream: vi.fn(),
  connectSse: vi.fn(),
  playYourTurnChime: vi.fn(),
  playApproachingChime: vi.fn(),
  playServedChime: vi.fn(),
  playSwapOfferChime: vi.fn(),
  playTestAlert: vi.fn(),
  unlockAudio: vi.fn(),
  vibratePattern: vi.fn(() => true),
  isVibrationSupported: vi.fn(() => true),
  getNotificationPermission: vi.fn<() => NotificationPermission | 'unsupported'>(() => 'default'),
  enableBrowserAlerts: vi.fn(async () => ({
    permission: 'granted' as NotificationPermission,
    pushSubscribed: true,
  })),
  disableBrowserAlerts: vi.fn(async () => undefined),
  ensurePushSubscription: vi.fn(async () => false),
  showLocalNotification: vi.fn(async () => undefined),
  isCrossOriginApi: vi.fn<() => boolean>(() => false),
  getCustomerToken: vi.fn<() => string | null>(() => null),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchToken: mocks.fetchToken,
  rejoinQueue: mocks.rejoinQueue,
  leaveQueue: mocks.leaveQueue,
  getSwapOptions: mocks.getSwapOptions,
  requestSwap: mocks.requestSwap,
  getSwapRequest: mocks.getSwapRequest,
  getSwapOffers: mocks.getSwapOffers,
  acceptSwap: mocks.acceptSwap,
  declineSwap: mocks.declineSwap,
  cancelSwap: mocks.cancelSwap,
}));

vi.mock('@/lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/client')>();
  return {
    ...actual,
    isCrossOriginApi: mocks.isCrossOriginApi,
    getCustomerToken: mocks.getCustomerToken,
  };
});

vi.mock('@/hooks/useQueueStream', () => ({
  useQueueStream: mocks.useQueueStream,
}));

vi.mock('@/lib/sse', () => ({
  connectSse: mocks.connectSse,
}));

vi.mock('@/lib/audio', () => ({
  VIBRATE_TURN_CALLED: [300, 120, 300, 120, 500],
  VIBRATE_APPROACHING: [180, 100, 180],
  VIBRATE_SWAP_OFFER: [200, 100, 200],
  VIBRATE_TEST: [140, 80, 140],
  playYourTurnChime: mocks.playYourTurnChime,
  playApproachingChime: mocks.playApproachingChime,
  playServedChime: mocks.playServedChime,
  playSwapOfferChime: mocks.playSwapOfferChime,
  playTestAlert: mocks.playTestAlert,
  unlockAudio: mocks.unlockAudio,
  vibratePattern: mocks.vibratePattern,
  isVibrationSupported: mocks.isVibrationSupported,
}));

vi.mock('@/lib/push', () => ({
  getNotificationPermission: mocks.getNotificationPermission,
  enableBrowserAlerts: mocks.enableBrowserAlerts,
  disableBrowserAlerts: mocks.disableBrowserAlerts,
  ensurePushSubscription: mocks.ensurePushSubscription,
  showLocalNotification: mocks.showLocalNotification,
}));

const WAITING_TOKEN: QueueToken = {
  id: 'token-1',
  queueId: 'queue-1',
  queueName: 'Walk-in',
  queuePrefix: 'A',
  seqNumber: 7,
  tokenCode: 'A-007',
  source: 'ONLINE',
  status: 'WAITING',
  createdAt: '2026-12-05T00:00:00Z',
  peopleAhead: 5,
  estimatedWaitSec: 600,
};

const SNAPSHOT: QueueSnapshot = {
  businessId: 'biz-1',
  queueId: 'queue-1',
  queueName: 'Walk-in',
  nowServing: [{ tokenCode: 'A-001' }],
  nextUp: [{ tokenCode: 'A-002' }],
  peopleAhead: 2,
  estimatedWaitSec: 180,
  updatedAt: '2026-12-05T00:10:00Z',
};

interface SseRegistration {
  eventName: string;
  onEvent: (payload: unknown) => void;
  events?: Record<string, (payload: unknown) => void>;
  onStateChange?: (state: 'connected' | 'connecting' | 'reconnecting') => void;
  close: () => void;
}

/** Captures every connectSse registration the LiveTicket page makes. */
function registerSse(): SseRegistration[] {
  const registrations: SseRegistration[] = [];
  mocks.connectSse.mockImplementation(
    (options: {
      eventName: string;
      onEvent: (payload: unknown) => void;
      events?: Record<string, (payload: unknown) => void>;
      onStateChange?: (state: 'connected' | 'connecting' | 'reconnecting') => void;
    }) => {
      registrations.push({
        eventName: options.eventName,
        onEvent: options.onEvent,
        events: options.events,
        onStateChange: options.onStateChange,
        close: () => undefined,
      });
      return { close: () => undefined };
    },
  );
  return registrations;
}

/** The SSE effect can register after the first snapshot paints, so wait for it. */
async function waitForSse(registrations: SseRegistration[]): Promise<SseRegistration> {
  await waitFor(() => {
    expect(registrations.length).toBeGreaterThan(0);
  });
  return registrations[0];
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderTicket(token: QueueToken) {
  return render(
    <MemoryRouter initialEntries={[`/t/${token.id}`]}>
      <Routes>
        <Route path="/t/:tokenId" element={<LiveTicketPage />} />
        <Route path="/" element={<span>home</span>} />
        <Route path="/t/:tokenId/any" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function mockStream(connectionState: 'connected' | 'reconnecting', snapshot: QueueSnapshot | null) {
  mocks.useQueueStream.mockReturnValue({
    snapshot,
    myToken: null,
    connected: connectionState === 'connected',
    connectionState,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  mocks.isCrossOriginApi.mockReturnValue(false);
  mocks.getCustomerToken.mockReturnValue(null);
  mocks.getSwapRequest.mockResolvedValue(null);
  mocks.getSwapOffers.mockResolvedValue([]);
});

describe('LiveTicketPage — SSE snapshot', () => {
  it('renders the live position, wait estimate and progress rail from the snapshot', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    registerSse();

    renderTicket(WAITING_TOKEN);
    expect(screen.getByRole('progressbar', { name: 'Loading your ticket' })).toBeInTheDocument();

    expect(await screen.findByText('2 people ahead • ~3 min wait')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Queue progress: 2 people ahead' }),
    ).toHaveAttribute('aria-valuenow', '3');
    expect(screen.getByText('Now Serving: A-001')).toBeInTheDocument();
    expect(screen.getByText('CONNECTED')).toBeInTheDocument();

    // Shop / queue header and ticket-holder fallbacks.
    expect(screen.getByRole('heading', { level: 1, name: 'Walk-in' })).toBeInTheDocument();
    expect(screen.getByText('Queue A')).toBeInTheDocument();
    expect(screen.getByText('GUEST')).toBeInTheDocument();
    expect(screen.getByText('Your Queue Token')).toBeInTheDocument();
    expect(screen.getByText('Turn Alert Active')).toBeInTheDocument();
    expect(
      screen.getByText('Tap to allow notifications so your turn rings even when locked'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leave Queue' })).toBeInTheDocument();
  });

  it('falls back to the token payload when no snapshot has arrived', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('reconnecting', null);
    registerSse();

    renderTicket(WAITING_TOKEN);

    expect(await screen.findByText('5 people ahead • ~10 min wait')).toBeInTheDocument();
    expect(screen.getByText('RECONNECTING…')).toBeInTheDocument();
  });
});

describe('LiveTicketPage — token.status transitions', () => {
  it('plays the turn chime and shows the turn state on CALLED', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const registration = await waitForSse(registrations);
    registration.onEvent({
      tokenId: 'token-1',
      tokenCode: 'A-007',
      status: 'CALLED',
    });

    expect(await screen.findByText("It's your turn!")).toBeInTheDocument();
    expect(screen.getByText('Please make your way to the counter.')).toBeInTheDocument();
    expect(mocks.playYourTurnChime).toHaveBeenCalledTimes(1);
  });

  it('shows the skipped banner and re-joins with a fresh token', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    const registrations = registerSse();
    mocks.rejoinQueue.mockResolvedValue({
      ...WAITING_TOKEN,
      id: 'token-2',
      seqNumber: 8,
      tokenCode: 'A-008',
    });

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const registration = await waitForSse(registrations);
    registration.onEvent({
      tokenId: 'token-1',
      tokenCode: 'A-007',
      status: 'SKIPPED',
    });

    expect(await screen.findByText('Your token was skipped')).toBeInTheDocument();
    expect(screen.getByText('Previous Queue Token')).toBeInTheDocument();
    expect(screen.getByText('Your turn passed')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /re-join queue/i }));

    await waitFor(() => {
      expect(mocks.rejoinQueue).toHaveBeenCalledWith('token-1');
    });
    // Reaching a fresh token: the page navigated to `/t/token-2` and re-fetched it.
    await waitFor(() => {
      expect(mocks.fetchToken).toHaveBeenCalledWith('token-2');
    });
  });

  it('mutes the turn alert when the alert card is tapped', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /turn alert active/i }));

    expect(screen.getByText('Turn Alert Muted')).toBeInTheDocument();
    expect(window.localStorage.getItem('queup.sound')).toBe('off');
  });

  it('ignores status events that do not belong to this token', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const registration = await waitForSse(registrations);
    registration.onEvent({ tokenId: 'other-token', status: 'SERVED' });

    expect(screen.queryByText(/All done/)).not.toBeInTheDocument();
    expect(screen.getByText('2 people ahead • ~3 min wait')).toBeInTheDocument();
  });
});

describe('LiveTicketPage — cached customer token.status stream', () => {
  it('passes the cached customer token so live status works across cookie policies', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    registerSse();
    mocks.isCrossOriginApi.mockReturnValue(false);
    mocks.getCustomerToken.mockReturnValue('customer-jwt');

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    await waitFor(() => {
      expect(mocks.connectSse).toHaveBeenCalled();
    });

    const calls = mocks.connectSse.mock.calls.map(
      (call) => call[0] as { eventName: string; token?: string },
    );
    const tokenStatus = calls.find((options) => options.eventName === 'token.status');

    expect(tokenStatus?.token).toBe('customer-jwt');
  });
});

describe('LiveTicketPage — token swap sheet', () => {
  const OPTIONS = [
    { targetTokenId: 't21', tokenCode: 'A-021', position: 15, estimatedWaitSec: 1080 },
    { targetTokenId: 't24', tokenCode: 'A-024', position: 18, estimatedWaitSec: 1260 },
  ];

  it('lists token-only swap candidates with their wait estimates', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOptions.mockResolvedValue(OPTIONS);
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await user.click(await screen.findByRole('button', { name: /swap my position/i }));

    expect(
      await screen.findByRole('heading', { name: 'Choose a ticket to swap with' }),
    ).toBeInTheDocument();
    expect(screen.getByText('A-021')).toBeInTheDocument();
    expect(screen.getByText('A-024')).toBeInTheDocument();
    expect(screen.getByText('Position 15 · ~18 min')).toBeInTheDocument();
    expect(screen.getByText('Position 18 · ~21 min')).toBeInTheDocument();
    expect(
      screen.getByText('No personal details are shared — only your ticket number.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Swap with A-021' }));
    await waitFor(() => {
      expect(mocks.requestSwap).toHaveBeenCalledWith('token-1', { targetTokenId: 't21' });
    });
  });

  it('shows a pending panel with a live countdown after requesting a swap', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOptions.mockResolvedValue(OPTIONS);
    mocks.requestSwap.mockResolvedValue({
      id: 'sr-1',
      requesterTokenCode: 'A-014',
      targetTokenCode: 'A-021',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await user.click(await screen.findByRole('button', { name: /swap my position/i }));
    await user.click(await screen.findByRole('button', { name: 'Swap with A-021' }));

    expect(await screen.findByText('Waiting on ticket A-021 to decide')).toBeInTheDocument();
    expect(screen.getByText('Request Expires In')).toBeInTheDocument();
    expect(screen.getByText(/^\d+:\d{2}$/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => {
      expect(mocks.cancelSwap).toHaveBeenCalledWith('token-1', 'sr-1');
    });
    await waitFor(() => {
      expect(screen.queryByText('Waiting on ticket A-021 to decide')).not.toBeInTheDocument();
    });
  });

  it('marks the request expired locally when the countdown reaches zero', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOptions.mockResolvedValue(OPTIONS);
    mocks.requestSwap.mockResolvedValue({
      id: 'sr-1',
      requesterTokenCode: 'A-014',
      targetTokenCode: 'A-021',
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 1500).toISOString(),
    });
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await user.click(await screen.findByRole('button', { name: /swap my position/i }));
    await user.click(await screen.findByRole('button', { name: 'Swap with A-021' }));
    expect(await screen.findByText('Waiting on ticket A-021 to decide')).toBeInTheDocument();

    expect(
      await screen.findByText('Swap declined or expired', {}, { timeout: 6000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Waiting on ticket A-021 to decide')).not.toBeInTheDocument();
  });
});

describe('LiveTicketPage — token.swap events on the existing stream', () => {
  it('updates token state immediately and re-fetches on requester ACCEPTED', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', null);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('5 people ahead • ~10 min wait');

    // The server has completed the swap — reconcile fetches return the new token.
    mocks.fetchToken.mockResolvedValue({
      ...WAITING_TOKEN,
      tokenCode: 'A-021',
      peopleAhead: 14,
      estimatedWaitSec: 1080,
    });

    const registration = await waitForSse(registrations);
    registration.events?.['token.swap']({
      tokenId: 'token-1',
      role: 'REQUESTER',
      status: 'ACCEPTED',
      tokenCode: 'A-021',
      position: 15,
      estimatedWaitSec: 1080,
    });

    expect(
      await screen.findByText('Swap accepted — you are now A-021 at Position 15'),
    ).toBeInTheDocument();
    expect(await screen.findByText('14 people ahead • ~18 min wait')).toBeInTheDocument();
    expect(screen.getAllByText('A-021').length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(mocks.fetchToken).toHaveBeenCalledWith('token-1');
    });
  });

  it('shows the declined outcome with a retry on requester DECLINED', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', null);
    const registrations = registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('5 people ahead • ~10 min wait');

    const registration = await waitForSse(registrations);
    registration.events?.['token.swap']({
      tokenId: 'token-1',
      role: 'REQUESTER',
      status: 'DECLINED',
    });

    expect(await screen.findByText('Swap declined or expired')).toBeInTheDocument();
    expect(
      screen.getByText('Your spot is unchanged. You can send a new swap request anytime.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Swap my position' }));
    await waitFor(() => {
      expect(mocks.getSwapOptions).toHaveBeenCalledWith('token-1');
    });
  });

  it('surfaces an incoming offer banner and plays the chime when unmuted', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', null);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('5 people ahead • ~10 min wait');

    const registration = await waitForSse(registrations);
    registration.events?.['token.swap']({
      tokenId: 'token-1',
      requestId: 'sr-1',
      tokenCode: 'A-007',
      role: 'TARGET',
      status: 'REQUESTING',
      position: 10,
      estimatedWaitSec: 720,
      peerTokenCode: 'A-014',
    });

    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();
    expect(mocks.playSwapOfferChime).toHaveBeenCalledTimes(1);
  });

  it('skips the offer chime when sound is muted', async () => {
    window.localStorage.setItem('queup.sound', 'off');
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', null);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('5 people ahead • ~10 min wait');

    const registration = await waitForSse(registrations);
    registration.events?.['token.swap']({
      tokenId: 'token-1',
      requestId: 'sr-1',
      tokenCode: 'A-007',
      role: 'TARGET',
      status: 'REQUESTING',
      position: 10,
      estimatedWaitSec: 720,
      peerTokenCode: 'A-014',
    });

    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();
    expect(mocks.playSwapOfferChime).not.toHaveBeenCalled();
  });

  it('accepts an incoming offer and updates the local ticket state', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOffers.mockResolvedValue([
      {
        requestId: 'sr-1',
        requesterTokenCode: 'A-014',
        position: 10,
        estimatedWaitSec: 600,
        expiresAt: '2026-12-16T12:02:00Z',
      },
    ]);
    mocks.acceptSwap.mockResolvedValue({
      myNewTokenCode: 'A-014',
      newPosition: 10,
      peerNewPosition: 15,
      newEstimatedWaitSec: 600,
    });
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();

    // The server has completed the swap — reconcile fetches return the new token.
    mocks.fetchToken.mockResolvedValue({
      ...WAITING_TOKEN,
      tokenCode: 'A-014',
      peopleAhead: 9,
      estimatedWaitSec: 600,
    });

    await user.click(screen.getByRole('button', { name: 'Swap' }));

    expect(
      await screen.findByText('Swap accepted — you are now A-014 at Position 10'),
    ).toBeInTheDocument();
    expect(await screen.findByText('9 people ahead • ~10 min wait')).toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.acceptSwap).toHaveBeenCalledWith('token-1', 'sr-1');
    });
  });

  it('declines an incoming offer and clears the banner', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOffers.mockResolvedValue([
      {
        requestId: 'sr-1',
        requesterTokenCode: 'A-014',
        position: 10,
        estimatedWaitSec: 600,
        expiresAt: '2026-12-16T12:02:00Z',
      },
    ]);
    mocks.declineSwap.mockResolvedValue({
      id: 'sr-1',
      requesterTokenCode: 'A-014',
      targetTokenCode: 'A-007',
      status: 'DECLINED',
      expiresAt: '2026-12-16T12:02:00Z',
    });
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(await screen.findByText('Offer declined')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
      ).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(mocks.declineSwap).toHaveBeenCalledWith('token-1', 'sr-1');
    });
  });

  it('reconciles swap state when the stream reconnects', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const registration = await waitForSse(registrations);
    const callsBeforeReconnect = mocks.getSwapOffers.mock.calls.length;
    expect(callsBeforeReconnect).toBeGreaterThanOrEqual(1); // mount reconciliation.

    registration.onStateChange?.('reconnecting');
    registration.onStateChange?.('connected');

    await waitFor(() => {
      expect(mocks.getSwapOffers.mock.calls.length).toBeGreaterThan(callsBeforeReconnect);
    });
  });

  it('removes a target offer banner when the peer cancels or the offer expires over SSE', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOffers.mockResolvedValue([
      {
        requestId: 'sr-1',
        requesterTokenCode: 'A-014',
        position: 10,
        estimatedWaitSec: 600,
        expiresAt: '2026-12-16T12:02:00Z',
      },
    ]);
    mockStream('connected', null);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();

    const registration = await waitForSse(registrations);
    registration.events?.['token.swap']({
      tokenId: 'token-1',
      requestId: 'sr-1',
      tokenCode: 'A-007',
      role: 'TARGET',
      status: 'CANCELLED',
      position: 6,
      estimatedWaitSec: 600,
      peerTokenCode: 'A-014',
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
      ).not.toBeInTheDocument();
    });
  });

  it('clears swap controls when the token leaves WAITING status', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.getSwapOffers.mockResolvedValue([
      {
        requestId: 'sr-1',
        requesterTokenCode: 'A-014',
        position: 10,
        estimatedWaitSec: 600,
        expiresAt: '2026-12-16T12:02:00Z',
      },
    ]);
    mockStream('connected', null);
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    expect(
      await screen.findByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
    ).toBeInTheDocument();

    const registration = await waitForSse(registrations);
    registration.onEvent({ tokenId: 'token-1', tokenCode: 'A-007', status: 'CALLED' });

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Ticket A-014 wants to swap with you' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Swap my position' })).not.toBeInTheDocument();
  });

  it('triggers approaching chime, vibration, and OS notification when entering <= 2 ahead', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    await waitFor(() => {
      expect(mocks.playApproachingChime).toHaveBeenCalledTimes(1);
    });
    expect(mocks.vibratePattern).toHaveBeenCalledWith([180, 100, 180]);
    expect(mocks.showLocalNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Almost your turn! Token A-007',
      }),
    );
  });

  it('tests alerts and enables browser notifications when Test is tapped', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', null);
    registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('5 people ahead • ~10 min wait');

    await user.click(screen.getByRole('button', { name: 'Test alert sound and vibration' }));

    expect(mocks.playTestAlert).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(mocks.enableBrowserAlerts).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mocks.showLocalNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'QueUp test alert',
        }),
      );
    });
  });

  it('allows dismissing the active CALLED alert ring', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mockStream('connected', SNAPSHOT);
    const registrations = registerSse();
    const user = userEvent.setup();

    renderTicket(WAITING_TOKEN);
    await screen.findByText('2 people ahead • ~3 min wait');

    const registration = await waitForSse(registrations);
    registration.onEvent({
      tokenId: 'token-1',
      tokenCode: 'A-007',
      status: 'CALLED',
    });

    const dismissBtn = await screen.findByRole('button', {
      name: /i'm on my way — dismiss alert/i,
    });
    expect(mocks.vibratePattern).toHaveBeenCalledWith([300, 120, 300, 120, 500]);
    expect(mocks.showLocalNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "It's your turn! Token A-007",
        requireInteraction: true,
      }),
    );

    await user.click(dismissBtn);
    expect(
      screen.queryByRole('button', { name: /i'm on my way — dismiss alert/i }),
    ).not.toBeInTheDocument();
  });
});
