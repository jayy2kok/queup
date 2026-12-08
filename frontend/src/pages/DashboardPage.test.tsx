import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/lib/api/schema';
import * as posterPdf from '@/lib/posterPdf';
import DashboardPage, {
  PosterContent,
  QueueCreateForm,
  QueueSettingsForm,
  SettingsPanel,
} from './DashboardPage';

type Business = components['schemas']['Business'];
type Queue = components['schemas']['Queue'];

const apiMocks = vi.hoisted(() => ({
  createQueue: vi.fn(),
  updateQueue: vi.fn(),
  updateMyBusiness: vi.fn(),
  requestBusinessOtp: vi.fn(),
  verifyBusinessOtp: vi.fn(),
  registerBusiness: vi.fn(),
  fetchMyBusiness: vi.fn(),
  logoutBusiness: vi.fn(),
  fetchDailyAnalytics: vi.fn(),
  listMyAppointments: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/endpoints')>();
  return {
    ...actual,
    createQueue: apiMocks.createQueue,
    updateQueue: apiMocks.updateQueue,
    updateMyBusiness: apiMocks.updateMyBusiness,
    requestBusinessOtp: apiMocks.requestBusinessOtp,
    verifyBusinessOtp: apiMocks.verifyBusinessOtp,
    registerBusiness: apiMocks.registerBusiness,
    fetchMyBusiness: apiMocks.fetchMyBusiness,
    logoutBusiness: apiMocks.logoutBusiness,
    fetchDailyAnalytics: apiMocks.fetchDailyAnalytics,
    listMyAppointments: apiMocks.listMyAppointments,
  };
});

function makeQueue(overrides: Partial<Queue>): Queue {
  return {
    id: 'q-1',
    businessId: 'biz-1',
    name: 'General Consultation',
    prefix: 'A',
    isOpen: true,
    avgServiceSec: 300,
    notifyAheadCount: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeBusiness(queues: Queue[]): Business {
  return {
    id: 'biz-1',
    ownerPhone: '+919876543210',
    ownerEmail: 'owner@citydental.test',
    name: 'City Dental Clinic',
    category: 'Clinics',
    slug: 'city-dental',
    address: '101 Main St',
    geofenceEnabled: false,
    directoryListed: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    queues,
  };
}

describe('PosterContent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('downloads the A4 poster PDF using the sole queue name without showing a dropdown', async () => {
    const user = userEvent.setup();
    const downloadSpy = vi
      .spyOn(posterPdf, 'downloadQrPosterPdf')
      .mockReturnValue('city-dental-qr-poster.pdf');

    render(<PosterContent business={makeBusiness([makeQueue({ name: 'Walk-in Desk' })])} />);

    expect(screen.queryByLabelText('Queue label on poster')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Download Print Poster \(PDF\)/i }));

    expect(downloadSpy).toHaveBeenCalledTimes(1);
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        businessName: 'City Dental Clinic',
        businessSlug: 'city-dental',
        queueName: 'Walk-in Desk',
      }),
    );
  });

  it('shows a queue selector when multiple queues exist and exports the chosen queue name', async () => {
    const user = userEvent.setup();
    const downloadSpy = vi
      .spyOn(posterPdf, 'downloadQrPosterPdf')
      .mockReturnValue('city-dental-qr-poster.pdf');

    render(
      <PosterContent
        business={makeBusiness([
          makeQueue({ id: 'q-1', name: 'Orthodontics', isOpen: false }),
          makeQueue({ id: 'q-2', name: 'Emergency Care', isOpen: true }),
        ])}
      />,
    );

    const select = screen.getByLabelText('Queue label on poster') as HTMLSelectElement;
    // Defaults to the first open queue.
    expect(select.value).toBe('q-2');

    await user.selectOptions(select, 'q-1');
    await user.click(screen.getByRole('button', { name: /Download Print Poster \(PDF\)/i }));

    expect(downloadSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        businessName: 'City Dental Clinic',
        businessSlug: 'city-dental',
        queueName: 'Orthodontics',
      }),
    );
  });
});

describe('Queue appointment settings', () => {
  beforeEach(() => {
    apiMocks.createQueue.mockReset();
    apiMocks.updateQueue.mockReset();
    apiMocks.updateMyBusiness.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes appointment slot, window and capacity when creating a queue', async () => {
    const user = userEvent.setup();
    apiMocks.createQueue.mockResolvedValue(makeQueue({}));

    render(<QueueCreateForm onCreated={vi.fn().mockResolvedValue(undefined)} />);

    await user.type(screen.getByLabelText('Queue name'), 'Consultation');
    await user.type(screen.getByLabelText('Prefix'), 'C');
    await user.type(screen.getByLabelText('Appointment slot (min)'), '30');

    // The window and capacity fields appear only once a positive slot length is set.
    expect(screen.getByLabelText('Open time')).toBeInTheDocument();
    expect(screen.getByLabelText('Close time')).toBeInTheDocument();
    expect(screen.getByLabelText('Bookings / slot')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create queue' }));

    expect(apiMocks.createQueue).toHaveBeenCalledTimes(1);
    expect(apiMocks.createQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Consultation',
        prefix: 'C',
        appointmentSlotMinutes: 30,
        appointmentOpenTime: '09:00',
        appointmentCloseTime: '18:00',
        appointmentCapacity: 1,
      }),
    );
  });

  it('sends appointmentSlotMinutes 0 when the slot field is cleared so booking is disabled', async () => {
    const user = userEvent.setup();
    apiMocks.updateQueue.mockResolvedValue(makeQueue({}));

    render(
      <QueueSettingsForm
        queue={makeQueue({
          appointmentSlotMinutes: 30,
          appointmentOpenTime: '09:00',
          appointmentCloseTime: '18:00',
          appointmentCapacity: 2,
        })}
        onSaved={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    await user.clear(screen.getByLabelText('Appointment slot (min)'));
    await user.click(screen.getByRole('button', { name: 'Save queue' }));

    expect(apiMocks.updateQueue).toHaveBeenCalledTimes(1);
    expect(apiMocks.updateQueue).toHaveBeenCalledWith(
      'q-1',
      expect.objectContaining({ appointmentSlotMinutes: 0 }),
    );
  });

  it('refuses to enable geo-fencing without coordinates and leaves the business untouched', async () => {
    const user = userEvent.setup();
    const onBusinessSaved = vi.fn();
    const onQueuesChanged = vi.fn().mockResolvedValue(makeBusiness([]));

    render(
      <MemoryRouter>
        <SettingsPanel
          business={makeBusiness([])}
          onBusinessSaved={onBusinessSaved}
          onQueuesChanged={onQueuesChanged}
        />
      </MemoryRouter>,
    );

    await user.click(
      screen.getByRole('switch', {
        name: 'Require customers to be near shop to join online',
      }),
    );

    expect(
      await screen.findByText(
        'Enter shop latitude and longitude (or use current location) before enabling geo-fencing.',
      ),
    ).toBeInTheDocument();
    expect(apiMocks.updateMyBusiness).not.toHaveBeenCalled();
  });
});

describe('DashboardPage passwordless OTP auth & sign out', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    apiMocks.logoutBusiness.mockResolvedValue(undefined);
    apiMocks.fetchDailyAnalytics.mockResolvedValue({
      date: '2026-12-08',
      shop: { served: 0, skipped: 0, avgWaitSec: 0, walkIns: 0, online: 0, totalTokens: 0 },
      queues: [],
      hourly: [],
    });
    apiMocks.listMyAppointments.mockResolvedValue([]);
  });

  it('signs in with phone OTP, caches the business token, and signs out cleanly', async () => {
    const business = makeBusiness([]);
    apiMocks.requestBusinessOtp.mockResolvedValue(undefined);
    apiMocks.verifyBusinessOtp.mockResolvedValue({
      accessToken: 'biz-jwt-123',
      tokenType: 'Bearer',
      expiresIn: 86400,
      business,
    });

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to your business' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Password/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Country code')).toHaveTextContent('+91');

    const ownerPhoneInput = screen.getByLabelText('Owner phone');
    await user.type(ownerPhoneInput, '987654321099');
    expect(ownerPhoneInput).toHaveValue('9876543210');
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(apiMocks.requestBusinessOtp).toHaveBeenCalledWith({ phone: '+919876543210' });

    await user.type(screen.getByLabelText('Verification Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(apiMocks.verifyBusinessOtp).toHaveBeenCalledWith({
      phone: '+919876543210',
      code: '000000',
    });
    expect(await screen.findByRole('heading', { name: 'City Dental Clinic' })).toBeInTheDocument();
    expect(window.localStorage.getItem('queup.businessToken')).toBe('biz-jwt-123');

    await user.click(screen.getByRole('button', { name: 'Sign Out' }));

    expect(await screen.findByText('You have been signed out.')).toBeInTheDocument();
    expect(window.localStorage.getItem('queup.businessToken')).toBeNull();
  });
});
