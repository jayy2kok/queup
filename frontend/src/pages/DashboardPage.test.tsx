import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/lib/api/schema';
import * as posterPdf from '@/lib/posterPdf';
import { PosterContent, QueueCreateForm, QueueSettingsForm, SettingsPanel } from './DashboardPage';

type Business = components['schemas']['Business'];
type Queue = components['schemas']['Queue'];

const apiMocks = vi.hoisted(() => ({
  createQueue: vi.fn(),
  updateQueue: vi.fn(),
  updateMyBusiness: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/endpoints')>();
  return {
    ...actual,
    createQueue: apiMocks.createQueue,
    updateQueue: apiMocks.updateQueue,
    updateMyBusiness: apiMocks.updateMyBusiness,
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
