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
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchToken: mocks.fetchToken,
  rejoinQueue: mocks.rejoinQueue,
  leaveQueue: mocks.leaveQueue,
}));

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

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('LiveTicketPage — SSE snapshot', () => {
  it('renders the live position and wait estimate from the queue snapshot', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.useQueueStream.mockReturnValue({
      snapshot: SNAPSHOT,
      myToken: null,
      connected: true,
      connectionState: 'connected',
    });
    registerSse();

    renderTicket(WAITING_TOKEN);
    expect(screen.getByRole('progressbar', { name: 'Loading your ticket' })).toBeInTheDocument();

    const position = await screen.findByText("You're 3 in line");
    expect(position).toBeInTheDocument();
    expect(screen.getByText(/Estimated wait ~3 min/)).toBeInTheDocument();
  });

  it('falls back to the token payload when no snapshot has arrived', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.useQueueStream.mockReturnValue({
      snapshot: null,
      myToken: null,
      connected: false,
      connectionState: 'reconnecting',
    });
    registerSse();

    renderTicket(WAITING_TOKEN);
    const position = await screen.findByText("You're 6 in line");
    expect(position).toBeInTheDocument();
    expect(screen.getByText(/Estimated wait ~10 min/)).toBeInTheDocument();
    expect(screen.getByText(/Reconnecting to live updates/)).toBeInTheDocument();
  });
});

describe('LiveTicketPage — token.status transitions', () => {
  it('plays the turn chime and shows the banner on CALLED', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.useQueueStream.mockReturnValue({
      snapshot: SNAPSHOT,
      myToken: null,
      connected: true,
      connectionState: 'connected',
    });
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText("You're 3 in line");

    registrations[0].onEvent({
      tokenId: 'token-1',
      tokenCode: 'A-007',
      status: 'CALLED',
    });

    expect(await screen.findByText("It's your turn!")).toBeInTheDocument();
    expect(mocks.playYourTurnChime).toHaveBeenCalledTimes(1);
  });

  it('offers a fresh-token re-join after SKIPPED and navigates to it', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.useQueueStream.mockReturnValue({
      snapshot: SNAPSHOT,
      myToken: null,
      connected: true,
      connectionState: 'connected',
    });
    const registrations = registerSse();
    mocks.rejoinQueue.mockResolvedValue({
      ...WAITING_TOKEN,
      id: 'token-2',
      seqNumber: 8,
      tokenCode: 'A-008',
    });

    renderTicket(WAITING_TOKEN);
    await screen.findByText("You're 3 in line");

    registrations[0].onEvent({
      tokenId: 'token-1',
      tokenCode: 'A-007',
      status: 'SKIPPED',
    });

    const skipped = await screen.findByText(/You were skipped while you were away/);
    expect(skipped).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Re-join queue' }));

    await waitFor(() => {
      expect(mocks.rejoinQueue).toHaveBeenCalledWith('token-1');
    });
    // Reaching a fresh token: the page navigated to `/t/token-2` and re-fetched it.
    await waitFor(() => {
      expect(mocks.fetchToken).toHaveBeenCalledWith('token-2');
    });
  });

  it('ignores status events that do not belong to this token', async () => {
    mocks.fetchToken.mockResolvedValue(WAITING_TOKEN);
    mocks.useQueueStream.mockReturnValue({
      snapshot: SNAPSHOT,
      myToken: null,
      connected: true,
      connectionState: 'connected',
    });
    const registrations = registerSse();

    renderTicket(WAITING_TOKEN);
    await screen.findByText("You're 3 in line");

    registrations[0].onEvent({ tokenId: 'other-token', status: 'SERVED' });

    expect(screen.queryByText(/All done/)).not.toBeInTheDocument();
    expect(screen.getByText("You're 3 in line")).toBeInTheDocument();
  });
});
