import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ShopDirectoryPage, { parseQueUpQrRoute } from './ShopDirectoryPage';

const mocks = vi.hoisted(() => ({
  searchBusinesses: vi.fn(),
  fetchMyTokens: vi.fn(),
  useCustomerAuth: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', () => ({
  searchBusinesses: mocks.searchBusinesses,
  fetchMyTokens: mocks.fetchMyTokens,
}));

vi.mock('@/hooks/useCustomerAuth', () => ({
  useCustomerAuth: mocks.useCustomerAuth,
}));

beforeEach(() => {
  // Guests have no active tokens; tests override this with their own fixture.
  mocks.fetchMyTokens.mockResolvedValue([]);
});

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderDirectory() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<ShopDirectoryPage />} />
        <Route path="/s/:slug" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('parseQueUpQrRoute', () => {
  it('accepts relative and absolute QueUp shop or ticket URLs', () => {
    expect(parseQueUpQrRoute('/s/city-dental')).toBe('/s/city-dental');
    expect(parseQueUpQrRoute('https://queup.app/s/city-dental/book')).toBe('/s/city-dental/book');
    expect(parseQueUpQrRoute('http://localhost:5173/t/tok-123')).toBe('/t/tok-123');
  });

  it('rejects unrelated or malformed payloads', () => {
    expect(parseQueUpQrRoute('')).toBeNull();
    expect(parseQueUpQrRoute('https://example.com/other')).toBeNull();
    expect(parseQueUpQrRoute('not-a-valid-url')).toBeNull();
  });
});

function createDetectorCtor(detectFn: () => Promise<Array<{ rawValue?: string }>>) {
  return class MockBarcodeDetector {
    static async getSupportedFormats() {
      return ['qr_code'];
    }

    detect = detectFn;
  };
}

describe('ShopDirectoryPage QR scanning', () => {
  const originalBarcodeDetector = (window as Window & { BarcodeDetector?: unknown })
    .BarcodeDetector;
  const originalMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      rememberedName: '',
      logout: vi.fn().mockResolvedValue(undefined),
    });
    mocks.searchBusinesses.mockResolvedValue({ items: [], page: 0, total: 0 });
  });

  afterEach(() => {
    if (originalBarcodeDetector === undefined) {
      delete (window as Window & { BarcodeDetector?: unknown }).BarcodeDetector;
    } else {
      (window as Window & { BarcodeDetector?: unknown }).BarcodeDetector = originalBarcodeDetector;
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('shows the guidance modal when camera or BarcodeDetector is unavailable', async () => {
    delete (window as Window & { BarcodeDetector?: unknown }).BarcodeDetector;
    const user = userEvent.setup();
    renderDirectory();

    await user.click(screen.getByRole('button', { name: 'Scan QR Code' }));

    expect(await screen.findByRole('dialog', { name: 'Scan Lobby QR Code' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search by shop name' })).toBeInTheDocument();
  });

  it('falls back to the guidance modal when camera permission is denied', async () => {
    (window as Window & { BarcodeDetector?: unknown }).BarcodeDetector = createDetectorCtor(
      async () => [],
    );
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    });

    const user = userEvent.setup();
    renderDirectory();

    await user.click(screen.getByRole('button', { name: 'Scan QR Code' }));

    expect(await screen.findByRole('button', { name: 'Search by shop name' })).toBeInTheDocument();
  });

  it('opens the live camera scanner when granted, stops tracks on cancel, and navigates on QR detection', async () => {
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const detectMock = vi
      .fn()
      .mockResolvedValue([{ rawValue: 'http://localhost:5173/s/demo-shop' }]);

    (window as Window & { BarcodeDetector?: unknown }).BarcodeDetector =
      createDetectorCtor(detectMock);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(fakeStream),
      },
    });

    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
      configurable: true,
      get: () => 2,
    });

    const user = userEvent.setup();
    renderDirectory();

    await user.click(screen.getByRole('button', { name: 'Scan QR Code' }));

    expect(await screen.findByLabelText('Live QR camera preview')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('path').textContent).toBe('/s/demo-shop');
    });
    expect(stopTrack).toHaveBeenCalled();
  });
});

describe('ShopDirectoryPage customer auth header', () => {
  beforeEach(() => {
    mocks.searchBusinesses.mockResolvedValue({ items: [], page: 0, total: 0 });
  });

  it('shows a Sign in link when signed out and a Business Owner Console footer link', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      rememberedName: '',
      logout: vi.fn(),
    });

    renderDirectory();

    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?returnTo=/',
    );
    expect(screen.getByRole('link', { name: /Business Owner Console/i })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    const brandLink = screen.getByRole('link', { name: /JM360 \(opens in a new tab\)/i });
    expect(brandLink).toHaveAttribute('href', 'https://jm360.in');
    expect(brandLink).toHaveAttribute('target', '_blank');
    expect(brandLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: 'Send feedback' })).toHaveAttribute(
      'href',
      'mailto:queup@jm360.in?subject=QueUp%20Feedback',
    );
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });

  it('shows the verified customer identity and signs out when Sign out is clicked', async () => {
    const logoutMock = vi.fn().mockResolvedValue(undefined);
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550192', displayName: 'Maya' },
      loading: false,
      rememberedName: 'Maya',
      logout: logoutMock,
      updateDisplayName: vi.fn(),
    });

    const user = userEvent.setup();
    renderDirectory();

    expect(await screen.findByText('Hi, Maya')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent('Signed out on this device.');
  });

  it('opens the edit-name modal when clicking the header identity and saves the updated name', async () => {
    const updateDisplayName = vi.fn().mockResolvedValue({ ok: true });
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+919876543210', displayName: 'Maya' },
      loading: false,
      rememberedName: 'Maya',
      logout: vi.fn(),
      updateDisplayName,
    });

    const user = userEvent.setup();
    renderDirectory();

    await user.click(await screen.findByRole('button', { name: 'Edit display name' }));
    const input = await screen.findByLabelText('Your Name');
    expect(input).toHaveValue('Maya');

    await user.clear(input);
    await user.type(input, 'Maya@Sharma');
    await user.click(screen.getByRole('button', { name: 'Save name' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Name can only contain letters, numbers, and spaces.',
    );
    expect(updateDisplayName).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, 'Maya Sharma');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(updateDisplayName).toHaveBeenCalledWith('Maya Sharma');
  });
});

describe('ShopDirectoryPage active tickets', () => {
  beforeEach(() => {
    mocks.searchBusinesses.mockResolvedValue({
      items: [
        {
          businessId: 'biz-a',
          slug: 'clinic-a',
          name: 'Clinic A',
          category: 'Clinic',
          address: '1 Main St',
          latitude: 40.71,
          longitude: -74.0,
          distanceKm: 1.2,
          geoFenced: false,
          queuesOpen: 1,
          estimatedWaitSec: 120,
        },
        {
          businessId: 'biz-b',
          slug: 'bank-b',
          name: 'Bank B',
          category: 'Bank',
          address: '2 Main St',
          latitude: 40.71,
          longitude: -74.0,
          distanceKm: 2.1,
          geoFenced: false,
          queuesOpen: 1,
          estimatedWaitSec: 300,
        },
      ],
      page: 0,
      total: 2,
    });
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'cust-1', phone: '+15550100', displayName: 'Maya' },
      loading: false,
      rememberedName: 'Maya',
      logout: vi.fn(),
      updateDisplayName: vi.fn(),
    });
    mocks.fetchMyTokens.mockResolvedValue([
      {
        id: 'token-a',
        queueId: 'queue-a',
        queueName: 'Check-in',
        queuePrefix: 'A',
        businessName: 'Clinic A',
        businessSlug: 'clinic-a',
        seqNumber: 1,
        tokenCode: 'A-001',
        source: 'ONLINE',
        status: 'WAITING',
        createdAt: '2026-12-05T00:00:00Z',
      },
      {
        id: 'token-b',
        queueId: 'queue-b',
        queueName: 'Cashier',
        queuePrefix: 'B',
        businessName: 'Bank B',
        businessSlug: 'bank-b',
        seqNumber: 4,
        tokenCode: 'B-001',
        source: 'ONLINE',
        status: 'CALLED',
        createdAt: '2026-12-05T00:00:00Z',
      },
    ]);
  });

  it('lists the customer’s active tickets across businesses and tags the matching cards', async () => {
    renderDirectory();

    expect(await screen.findByRole('heading', { name: 'Your Active Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /A-001/ })).toHaveAttribute('href', '/t/token-a');
    expect(screen.getByRole('link', { name: /B-001/ })).toHaveAttribute('href', '/t/token-b');
    expect(screen.getByText('A-001')).toBeInTheDocument();

    // Compact indicators on the matching directory cards after the search settles.
    const pillA = await screen.findByText('Ticket A-001 • Waiting');
    expect(pillA.closest('a')).toHaveAttribute('href', '/s/clinic-a');
    const pillB = screen.getByText('Ticket B-001 • Your turn');
    expect(pillB.closest('a')).toHaveAttribute('href', '/s/bank-b');
  });
});
