import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/lib/api/schema';
import * as posterPdf from '@/lib/posterPdf';
import { PosterContent } from './DashboardPage';

type Business = components['schemas']['Business'];
type Queue = components['schemas']['Queue'];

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
