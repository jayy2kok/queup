import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './LoginPage';

const mocks = vi.hoisted(() => ({
  useCustomerAuth: vi.fn(),
}));

vi.mock('@/hooks/useCustomerAuth', () => ({
  useCustomerAuth: mocks.useCustomerAuth,
}));

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderLogin(entry = '/login?returnTo=/s/demo-shop') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/s/:slug" element={<LocationProbe />} />
        <Route path="/" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requests OTP, verifies code, and redirects to returnTo', async () => {
    const sendOtp = vi.fn().mockResolvedValue({ ok: true });
    const login = vi.fn().mockResolvedValue({
      ok: true,
      auth: {
        accessToken: 'jwt',
        tokenType: 'Bearer',
        expiresIn: 2592000,
        customer: { id: 'c1', phone: '+919876543210', displayName: 'Maya' },
      },
    });
    const setRememberedName = vi.fn();

    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      error: null,
      rememberedName: '',
      sendOtp,
      login,
      logout: vi.fn(),
      setRememberedName,
    });

    const user = userEvent.setup();
    renderLogin();

    expect(screen.getByLabelText('Country code')).toHaveTextContent('+91');

    await user.type(screen.getByLabelText('Phone Number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(sendOtp).toHaveBeenCalledWith('+919876543210');

    await user.type(screen.getByLabelText('Verification Code'), '000000');
    await user.type(screen.getByLabelText('Your Name'), 'Maya');
    await user.click(screen.getByRole('button', { name: 'Verify & Save Profile' }));

    expect(login).toHaveBeenCalledWith('+919876543210', '000000', 'Maya');
    expect(setRememberedName).toHaveBeenCalledWith('Maya');
    expect(await screen.findByTestId('path')).toHaveTextContent('/s/demo-shop');
  });

  it('rejects non-+91 country codes in the phone input', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      error: null,
      rememberedName: '',
      sendOtp: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
    });

    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Phone Number'), '+14155550192');

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Only +91 (10-digit) phone numbers are supported.',
    );
    expect(screen.getByRole('button', { name: 'Send OTP' })).toBeDisabled();
  });

  it('shows active session controls when already signed in and supports switching accounts', async () => {
    const logout = vi.fn().mockResolvedValue(undefined);
    mocks.useCustomerAuth.mockReturnValue({
      customer: { id: 'c1', phone: '+919876543210', displayName: 'Maya' },
      loading: false,
      error: null,
      rememberedName: 'Maya',
      sendOtp: vi.fn(),
      login: vi.fn(),
      logout,
      setRememberedName: vi.fn(),
    });

    const user = userEvent.setup();
    renderLogin();

    expect(screen.getByText('VERIFIED SESSION')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Signed in as Maya/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sign out & switch number/i }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
