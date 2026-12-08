import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { components } from '@/lib/api/schema';
import AppointmentBookingPage from './AppointmentBookingPage';

type BusinessPublic = components['schemas']['BusinessPublic'];
type AppointmentSlot = components['schemas']['AppointmentSlot'];

const apiMocks = vi.hoisted(() => ({
  fetchBusinessBySlug: vi.fn(),
  fetchAvailableSlots: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/endpoints')>();
  return {
    ...actual,
    fetchBusinessBySlug: apiMocks.fetchBusinessBySlug,
    fetchAvailableSlots: apiMocks.fetchAvailableSlots,
  };
});

vi.mock('@/hooks/useCustomerAuth', () => ({
  useCustomerAuth: () => ({ rememberedName: '', customer: null }),
}));

const shop: BusinessPublic = {
  businessId: 'biz-1',
  name: 'City Dental Clinic',
  category: 'Clinics',
  slug: 'city-dental',
  address: '101 Main St',
  latitude: null,
  longitude: null,
  geofenceEnabled: false,
  geofenceRadiusM: null,
  directoryListed: true,
  queues: [
    {
      queueId: 'q-1',
      name: 'General Consultation',
      prefix: 'A',
      isOpen: true,
      peopleWaiting: 0,
      estimatedWaitSec: 0,
      notifyAheadCount: 2,
      avgServiceSec: 300,
    },
  ],
};

function slot(startOffsetMs: number, available = 1): AppointmentSlot {
  const start = new Date(Date.now() + startOffsetMs);
  const end = new Date(start.getTime() + 30 * 60_000);
  return {
    slotStart: start.toISOString(),
    slotEnd: end.toISOString(),
    available,
    capacity: 1,
  };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/city-dental/book']}>
      <Routes>
        <Route path="/:slug/book" element={<AppointmentBookingPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AppointmentBookingPage', () => {
  beforeEach(() => {
    apiMocks.fetchBusinessBySlug.mockReset();
    apiMocks.fetchAvailableSlots.mockReset();
    apiMocks.fetchBusinessBySlug.mockResolvedValue(shop);
  });

  it("hides today's past slots and auto-selects the next upcoming one", async () => {
    const past = slot(-60 * 60_000);
    const upcoming = slot(2 * 60 * 60_000);
    apiMocks.fetchAvailableSlots.mockResolvedValue([past, upcoming]);

    renderPage();

    const slotGroup = await screen.findByRole('radiogroup', { name: 'Available Slots' });
    const radios = within(slotGroup).getAllByRole('radio');
    expect(radios).toHaveLength(1);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
  });

  it('shows the no-upcoming-slots hint when every remaining slot has already started', async () => {
    apiMocks.fetchAvailableSlots.mockResolvedValue([slot(-60 * 60_000), slot(-10 * 60_000)]);

    renderPage();

    expect(await screen.findByText('No upcoming slots left for today')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Available Slots' })).not.toBeInTheDocument();
  });
});
