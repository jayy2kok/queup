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

  it('skips name step and redirects immediately when returning customer already has a name', async () => {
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
    const updateDisplayName = vi.fn();

    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      error: null,
      rememberedName: '',
      sendOtp,
      login,
      logout: vi.fn(),
      setRememberedName,
      updateDisplayName,
    });

    const user = userEvent.setup();
    renderLogin();

    expect(screen.getByLabelText('Country code')).toHaveTextContent('+91');
    expect(screen.queryByLabelText('Your Name')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Phone Number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    expect(sendOtp).toHaveBeenCalledWith('+919876543210');

    await user.type(screen.getByLabelText('Verification Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify OTP' }));

    expect(login).toHaveBeenCalledWith('+919876543210', '000000');
    expect(setRememberedName).toHaveBeenCalledWith('Maya');
    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(await screen.findByTestId('path')).toHaveTextContent('/s/demo-shop');
  });

  it('asks for name in step 2 with empty input when first-time customer has no name in DB', async () => {
    const sendOtp = vi.fn().mockResolvedValue({ ok: true });
    const updateDisplayName = vi.fn().mockResolvedValue({
      ok: true,
      auth: {
        accessToken: 'jwt-2',
        tokenType: 'Bearer',
        expiresIn: 2592000,
        customer: { id: 'c1', phone: '+919876543210', displayName: 'Maya' },
      },
    });
    const authState = {
      customer: null as { id: string; phone: string; displayName: string | null } | null,
      loading: false,
      error: null,
      rememberedName: '',
      sendOtp,
      login: vi.fn().mockImplementation(async () => {
        authState.customer = { id: 'c1', phone: '+919876543210', displayName: null };
        return {
          ok: true,
          auth: {
            accessToken: 'jwt-1',
            tokenType: 'Bearer',
            expiresIn: 2592000,
            customer: authState.customer,
          },
        };
      }),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
      updateDisplayName,
    };

    mocks.useCustomerAuth.mockImplementation(() => ({ ...authState }));

    const user = userEvent.setup();
    renderLogin();

    await user.type(screen.getByLabelText('Phone Number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Send OTP' }));
    await user.type(screen.getByLabelText('Verification Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify OTP' }));

    const nameInput = await screen.findByLabelText('Your Name');
    expect(nameInput).toHaveValue('');
    expect(screen.queryByRole('button', { name: /Skip for now/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save & Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter your name.');

    await user.type(nameInput, '123456');
    expect(await screen.findByRole('alert')).toHaveTextContent('Name cannot contain only numbers.');

    await user.clear(nameInput);
    await user.type(nameInput, 'Maya@Patel');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Name can only contain letters, numbers, and spaces.',
    );

    await user.clear(nameInput);
    await user.type(nameInput, 'A'.repeat(36));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Name cannot be longer than 35 characters.',
    );

    await user.click(screen.getByRole('button', { name: 'Save & Continue' }));
    expect(updateDisplayName).not.toHaveBeenCalled();

    await user.clear(nameInput);
    await user.type(nameInput, 'Maya');
    await user.click(screen.getByRole('button', { name: 'Save & Continue' }));

    expect(updateDisplayName).toHaveBeenCalledWith('Maya');
    expect(await screen.findByTestId('path')).toHaveTextContent('/s/demo-shop');
  });

  it('allows only 10 digits in the phone input and strips non-digits or extra digits', async () => {
    mocks.useCustomerAuth.mockReturnValue({
      customer: null,
      loading: false,
      error: null,
      rememberedName: '',
      sendOtp: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
      setRememberedName: vi.fn(),
      updateDisplayName: vi.fn(),
    });

    const user = userEvent.setup();
    renderLogin();

    const phoneInput = screen.getByLabelText('Phone Number');
    await user.type(phoneInput, '98ab76-543210999');

    expect(phoneInput).toHaveValue('9876543210');
    expect(screen.getByRole('button', { name: 'Send OTP' })).toBeEnabled();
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
      updateDisplayName: vi.fn(),
    });

    const user = userEvent.setup();
    renderLogin();

    expect(screen.getByText('VERIFIED SESSION')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Signed in as Maya/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Sign out & switch number/i }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
