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
  useQueueStream: vi.fn(),
  connectSse: vi.fn(),
  playYourTurnChime: vi.fn(),
  playServedChime: vi.fn(),
  isCrossOriginApi: vi.fn<() => boolean>(() => false),
  getCustomerToken: vi.fn<() => string | null>(() => null),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchToken: mocks.fetchToken,
  rejoinQueue: mocks.rejoinQueue,
  leaveQueue: mocks.leaveQueue,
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
  playYourTurnChime: mocks.playYourTurnChime,
  playServedChime: mocks.playServedChime,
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
  close: () => void;
}

/** Captures every connectSse registration the LiveTicket page makes. */
function registerSse(): SseRegistration[] {
  const registrations: SseRegistration[] = [];
  mocks.connectSse.mockImplementation(
    (options: { eventName: string; onEvent: (payload: unknown) => void }) => {
      registrations.push({
        eventName: options.eventName,
        onEvent: options.onEvent,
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
    expect(screen.getByText('SMS & Web alert set for 2 turns ahead')).toBeInTheDocument();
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
