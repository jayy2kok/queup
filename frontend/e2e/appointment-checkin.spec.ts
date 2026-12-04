import { expect, test } from '@playwright/test';
import { bookFirstAppointment, customerSession, seedShopAndQueue } from './api';
import { e2eStamp, phoneFor, signInBusiness } from './helpers';

test.describe('Appointment check-in', () => {
  test('loads a booked appointment and checks the customer in from the dashboard', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp, { appointment: true });

    // A customer books one of tomorrow's slots ahead of time (API-driven setup).
    const customerToken = await customerSession(phoneFor(stamp), 'Ava Sharma');
    const appointment = await bookFirstAppointment(
      customerToken,
      shop.slug,
      queue.id,
      'Ava Sharma',
    );
    expect(appointment.status).toBe('BOOKED');

    await signInBusiness(page, shop.ownerEmail, shop.password);

    // The Appointments tab lets staff load an appointment by id.
    await page.getByRole('tab', { name: 'Appointments' }).click();
    await page.locator('#appointment-id').fill(appointment.id);
    await page.getByRole('button', { name: 'Load' }).click();

    // Detail card renders the booking and the customer.
    await expect(page.getByText(/Booking /)).toBeVisible();
    await expect(page.getByText('Ava Sharma')).toBeVisible();
    await expect(page.getByText('BOOKED', { exact: true })).toBeVisible();

    // Check in converts the booking into a waiting token.
    await page.getByRole('button', { name: 'Check in' }).click();
    await expect(page.getByText(/Checked in as A-00\d/)).toBeVisible();
    await expect(page.getByText('CHECKED_IN', { exact: true })).toBeVisible();
  });
});
