import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import ShopPage from './ShopPage';

type BusinessPublic = components['schemas']['BusinessPublic'];
type QueueSummary = components['schemas']['QueueSummary'];

const mocks = vi.hoisted(() => ({
  fetchBusinessBySlug: vi.fn(),
  joinQueue: vi.fn(),
  fetchMyTokens: vi.fn(),
  useCustomerAuth: vi.fn(),
  useGeolocation: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchBusinessBySlug: mocks.fetchBusinessBySlug,
  joinQueue: mocks.joinQueue,
  fetchMyTokens: mocks.fetchMyTokens,
}));

vi.mock('@/hooks/useCustomerAuth', () => ({
  useCustomerAuth: mocks.useCustomerAuth,
}));

vi.mock('@/hooks/useGeolocation', () => ({
  useGeolocation: mocks.useGeolocation,
}));

const OPEN_QUEUE: QueueSummary = {
  queueId: 'queue-1',
  name: 'Walk-in',
  prefix: 'A',
  isOpen: true,
  peopleWaiting: 5,
  estimatedWaitSec: 600,
  notifyAheadCount: 2,
  avgServiceSec: 120,
};

function buildShop(overrides: Partial<BusinessPublic> = {}): BusinessPublic {
  return {
    businessId: 'biz-1',
    name: 'Test Café',
    category: 'CAFE',
    slug: 'test-cafe',
    address: '1 Main St',
    latitude: 40.7143,
    longitude: -74.006,
    geofenceEnabled: false,
    geofenceRadiusM: null,
    directoryListed: true,
    queues: [OPEN_QUEUE],
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderShop(shop: BusinessPublic) {
  mocks.fetchBusinessBySlug.mockResolvedValue(shop);
  return render(
    <MemoryRouter initialEntries={['/s/test-cafe']}>
      <Routes>
        <Route path="/s/:slug" element={<ShopPage />} />
        <Route path="/s/:slug/book" element={<LocationProbe />} />
        <Route path="/login" element={<LocationProbe />} />
        <Route path="/t/:tokenId" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  // Guests have no tokens; signed-in tests override this with their own fixture.
  mocks.fetchMyTokens.mockResolvedValue([]);
});

describe('ShopPage — one-tap join vs OTP login', () => {
  it('routes a guest to the OTP login page with a returnTo for the shop', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn(),
    });

    renderShop(buildShop());

    const user = userEvent.setup();
    const joinLink = await screen.findByRole('link', { name: 'Join Queue in 1 Tap' });
    expect(joinLink.getAttribute('href')).toBe('/login?returnTo=/s/test-cafe');

    await user.click(joinLink);
    await screen.findByTestId('path');
    expect(screen.getByTestId('path').textContent).toBe('/login');
  });

  it('gives a returning customer a one-tap join that keeps their remembered name', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: {
        id: 'cust-1',
        phone: '+15550100',
        displayName: 'Maya Patel',
        lastLoginAt: '2026-12-01T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      loading: false,
      error: null,
      rememberedName: 'Maya Patel',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn(),
    });
    mocks.joinQueue.mockResolvedValue({
      id: 'token-99',
      queueId: 'queue-1',
      queueName: 'Walk-in',
      queuePrefix: 'A',
      seqNumber: 14,
      tokenCode: 'A-014',
      source: 'ONLINE',
      status: 'WAITING',
      createdAt: '2026-12-05T00:00:00Z',
    });

    renderShop(buildShop());

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    await waitFor(() => {
      expect(mocks.joinQueue).toHaveBeenCalledWith('queue-1', {
        displayName: 'Maya Patel',
        latitude: undefined,
        longitude: undefined,
      });
    });
    await screen.findByTestId('path');
    expect(screen.getByTestId('path').textContent).toBe('/t/token-99');
  });

  it('does not send a display name when nothing is remembered', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: {
        id: 'cust-1',
        phone: '+15550100',
        displayName: null,
        lastLoginAt: '2026-12-01T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn(),
    });
    mocks.joinQueue.mockResolvedValue({
      id: 'token-1',
      queueId: 'queue-1',
      queueName: 'Walk-in',
      queuePrefix: 'A',
      seqNumber: 1,
      tokenCode: 'A-001',
      source: 'ONLINE',
      status: 'WAITING',
      createdAt: '2026-12-05T00:00:00Z',
    });

    renderShop(buildShop());

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    await waitFor(() => {
      expect(mocks.joinQueue).toHaveBeenCalledWith('queue-1', {
        displayName: undefined,
        latitude: undefined,
        longitude: undefined,
      });
    });
  });
});

describe('ShopPage — geo-fence', () => {
  it('blocks the join when the customer is outside the shop radius', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550100', displayName: null },
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn().mockResolvedValue({ latitude: 51.5074, longitude: -0.1278 }), // ~5,500 km from NYC
    });

    renderShop(buildShop({ geofenceEnabled: true, geofenceRadiusM: 500 }));

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    const error = await screen.findByText("You are outside the shop's location area");
    expect(error).toBeInTheDocument();
    expect(mocks.joinQueue).not.toHaveBeenCalled();
  });

  it('requires location access before joining a geo-fenced queue', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550100', displayName: null },
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: { kind: 'permission-denied', message: 'denied' },
      isLocating: false,
      locate: vi.fn().mockResolvedValue(null),
    });

    renderShop(buildShop({ geofenceEnabled: true, geofenceRadiusM: 500 }));

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    const error = await screen.findByText(/Location is required to join this queue/);
    expect(error).toBeInTheDocument();
    expect(mocks.joinQueue).not.toHaveBeenCalled();
  });

  it('allows the join when the customer is inside the shop radius', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550100', displayName: null },
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn().mockResolvedValue({ latitude: 40.71431, longitude: -74.006 }),
    });
    mocks.joinQueue.mockResolvedValue({
      id: 'token-fence',
      queueId: 'queue-1',
      queueName: 'Walk-in',
      queuePrefix: 'A',
      seqNumber: 2,
      tokenCode: 'A-002',
      source: 'ONLINE',
      status: 'WAITING',
      createdAt: '2026-12-05T00:00:00Z',
    });

    renderShop(buildShop({ geofenceEnabled: true, geofenceRadiusM: 500 }));

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    await waitFor(() => {
      expect(mocks.joinQueue).toHaveBeenCalledWith(
        'queue-1',
        expect.objectContaining({
          displayName: undefined,
          latitude: 40.71431,
          longitude: -74.006,
        }),
      );
    });
    await screen.findByTestId('path');
    expect(screen.getByTestId('path').textContent).toBe('/t/token-fence');
  });

  it('surfaces an existing active token as a link back to the live ticket', async () => {
    const existingToken: components['schemas']['QueueToken'] = {
      id: 'token-active',
      queueId: 'queue-1',
      queueName: 'Walk-in',
      queuePrefix: 'A',
      seqNumber: 3,
      tokenCode: 'A-003',
      source: 'ONLINE',
      status: 'WAITING',
      createdAt: '2026-12-05T00:00:00Z',
    };
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550100', displayName: null },
      loading: false,
      error: null,
      rememberedName: '',
      login: vi.fn(),
      sendOtp: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn(),
    });
    mocks.joinQueue.mockRejectedValue(
      new ApiError(409, 'ACTIVE_TOKEN_EXISTS', 'You already have an active token', {
        token: existingToken,
      }),
    );

    renderShop(buildShop());

    const user = userEvent.setup();
    const joinButton = await screen.findByRole('button', { name: 'Join Queue in 1 Tap' });
    await user.click(joinButton);

    const ticketLink = await screen.findByRole('link', { name: 'View your ticket' });
    expect(ticketLink.getAttribute('href')).toBe('/t/token-active');
  });
});

function mockSignedOutAuth() {
  mocks.useCustomerAuth.mockReturnValue({
    customer: null,
    loading: false,
    error: null,
    rememberedName: '',
    login: vi.fn(),
    sendOtp: vi.fn(),
    logout: vi.fn(),
    setRememberedName: vi.fn(),
  });
}

function mockIdleGeolocation() {
  mocks.useGeolocation.mockReturnValue({
    coords: null,
    error: null,
    isLocating: false,
    locate: vi.fn(),
  });
}

/** A verified customer session; `fetchMyTokens` still needs a per-test fixture. */
function mockSignedInCustomer(displayName: string | null = 'Maya Patel') {
  mocks.useCustomerAuth.mockReturnValue({
    customer: {
      id: 'cust-1',
      phone: '+15550100',
      displayName,
      lastLoginAt: '2026-12-01T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    loading: false,
    error: null,
    rememberedName: displayName ?? '',
    login: vi.fn(),
    sendOtp: vi.fn(),
    logout: vi.fn(),
    setRememberedName: vi.fn(),
  });
}

/** A minimal WAITING token record for the mocked `/tokens/me` response. */
function activeToken(overrides: Partial<components['schemas']['QueueToken']> = {}) {
  return {
    id: 'token-1',
    queueId: 'queue-1',
    queueName: 'Walk-in',
    queuePrefix: 'A',
    seqNumber: 3,
    tokenCode: 'A-003',
    source: 'ONLINE' as const,
    status: 'WAITING' as const,
    createdAt: '2026-12-05T00:00:00Z',
    peopleAhead: 0,
    estimatedWaitSec: 0,
    ...overrides,
  };
}

describe('ShopPage — queue cards', () => {
  it('renders an open queue with a join control and a closed queue without one', async () => {
    mockSignedOutAuth();
    mockIdleGeolocation();

    const closedQueue: QueueSummary = {
      ...OPEN_QUEUE,
      queueId: 'queue-2',
      name: 'Hygiene & Cleaning',
      prefix: 'C',
      isOpen: false,
    };
    renderShop(buildShop({ queues: [OPEN_QUEUE, closedQueue] }));

    expect(await screen.findByText('Hygiene & Cleaning')).toBeInTheDocument();
    expect(screen.getByText('CLOSED')).toBeInTheDocument();
    expect(screen.getByText('This queue is closed')).toBeInTheDocument();
    expect(screen.getByText('Prefix A')).toBeInTheDocument();
    expect(screen.getByText('Prefix C')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Join Queue in 1 Tap' })).toHaveLength(1);
  });

  it('switches to the appointment explainer and deep-links into booking', async () => {
    mockSignedOutAuth();
    mockIdleGeolocation();
    renderShop(buildShop());

    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Book Appointment' }));

    expect(screen.getByText('Next Available Today')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Book an appointment' }));

    await screen.findByTestId('path');
    expect(screen.getByTestId('path').textContent).toBe('/s/test-cafe/book');
  });
});

describe('ShopPage — existing tickets for a queued customer', () => {
  it('shows the existing ticket on the matching queue and keeps the join button on the other', async () => {
    const secondQueue: QueueSummary = {
      ...OPEN_QUEUE,
      queueId: 'queue-2',
      name: 'Hygiene & Cleaning',
      prefix: 'C',
    };
    mockSignedInCustomer();
    mockIdleGeolocation();
    mocks.fetchMyTokens.mockResolvedValue([activeToken({ id: 'token-q1', tokenCode: 'A-003' })]);

    renderShop(buildShop({ queues: [OPEN_QUEUE, secondQueue] }));

    const ticketLink = await screen.findByRole('link', { name: 'View your ticket' });
    expect(ticketLink.getAttribute('href')).toBe('/t/token-q1');
    expect(screen.getByText('A-003')).toBeInTheDocument();
    expect(screen.getByText("You're next!")).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    // Queue 2 still offers one-tap join.
    expect(screen.getAllByRole('button', { name: 'Join Queue in 1 Tap' })).toHaveLength(1);
  });

  it('shows the existing ticket even when the queue is closed', async () => {
    const closedQueue: QueueSummary = {
      ...OPEN_QUEUE,
      queueId: 'queue-closed',
      name: 'Cleaning',
      prefix: 'C',
      isOpen: false,
      peopleWaiting: 0,
      estimatedWaitSec: 0,
    };
    mockSignedInCustomer();
    mockIdleGeolocation();
    mocks.fetchMyTokens.mockResolvedValue([
      activeToken({
        id: 'token-closed',
        queueId: 'queue-closed',
        queueName: 'Cleaning',
        queuePrefix: 'C',
        tokenCode: 'C-002',
        source: 'WALK_IN',
        status: 'CALLED',
      }),
    ]);

    renderShop(buildShop({ queues: [OPEN_QUEUE, closedQueue] }));

    const ticketLink = await screen.findByRole('link', { name: 'View your ticket' });
    expect(ticketLink.getAttribute('href')).toBe('/t/token-closed');
    expect(screen.getByText('C-002')).toBeInTheDocument();
    expect(screen.getByText("It's your turn!")).toBeInTheDocument();
    expect(screen.getByText('Your turn')).toBeInTheDocument();
    expect(screen.queryByText('CLOSED')).not.toBeInTheDocument();
    expect(screen.queryByText('This queue is closed')).not.toBeInTheDocument();
  });

  it('shows the existing ticket on a geo-fenced shop instead of the join flow', async () => {
    mockSignedInCustomer();
    mockIdleGeolocation();
    mocks.fetchMyTokens.mockResolvedValue([
      activeToken({
        id: 'token-fence',
        tokenCode: 'A-007',
        peopleAhead: 2,
        estimatedWaitSec: 180,
      }),
    ]);

    renderShop(buildShop({ geofenceEnabled: true, geofenceRadiusM: 500 }));

    const ticketLink = await screen.findByRole('link', { name: 'View your ticket' });
    expect(ticketLink.getAttribute('href')).toBe('/t/token-fence');
    expect(screen.getByText('A-007')).toBeInTheDocument();
    expect(screen.getByText('2 people ahead • ~3 min wait')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join Queue in 1 Tap' })).not.toBeInTheDocument();
  });

  it('never fetches active tokens for an unauthenticated guest and keeps the login link', async () => {
    mockSignedOutAuth();
    mockIdleGeolocation();

    renderShop(buildShop());

    const joinLink = await screen.findByRole('link', { name: 'Join Queue in 1 Tap' });
    expect(joinLink.getAttribute('href')).toBe('/login?returnTo=/s/test-cafe');
    expect(mocks.fetchMyTokens).not.toHaveBeenCalled();
  });
});

describe('ShopPage — geo-fence proximity strip', () => {
  it('confirms proximity within the shop radius', async () => {
    mockSignedOutAuth();
    mocks.useGeolocation.mockReturnValue({
      coords: null,
      error: null,
      isLocating: false,
      locate: vi.fn().mockResolvedValue({ latitude: 40.71431, longitude: -74.006 }),
    });
    renderShop(buildShop({ geofenceEnabled: true, geofenceRadiusM: 500 }));

    expect(await screen.findByText('Location check required')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Enable location' }));

    expect(await screen.findByText('Proximity verified: Within 500m of shop')).toBeInTheDocument();
  });
});
