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

    // The Appointments & Analytics tab lists the booked appointment for the day.
    await page.getByRole('tab', { name: 'Appointments & Analytics' }).click();

    // The appointment was booked into tomorrow's first slot, so pin the day.
    const appointmentDate = new Date(appointment.slotStart);
    const dateIso = appointmentDate.toISOString().slice(0, 10);
    await page.locator('#appointments-date').fill(dateIso);

    // Detail row renders the booking and the customer (the name is shortened to initials).
    const row = page.getByRole('row').filter({ hasText: 'A. Sharma' });
    await expect(row.getByText('Booked', { exact: true })).toBeVisible();

    // Check in converts the booking into a waiting token.
    await row.getByRole('button', { name: 'Check In → Issue Token' }).click();
    await expect(row.getByText('Checked in', { exact: true })).toBeVisible();
  });
});
