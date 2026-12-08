import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCustomerAuth } from './useCustomerAuth';

const mocks = vi.hoisted(() => ({
  fetchMe: vi.fn(),
  logout: vi.fn(),
  requestOtp: vi.fn(),
  verifyOtp: vi.fn(),
  isCrossOriginApi: vi.fn(),
  setCustomerToken: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchMe: mocks.fetchMe,
  logout: mocks.logout,
  requestOtp: mocks.requestOtp,
  verifyOtp: mocks.verifyOtp,
}));

vi.mock('@/lib/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/client')>();
  return {
    ...actual,
    isCrossOriginApi: mocks.isCrossOriginApi,
    setCustomerToken: mocks.setCustomerToken,
  };
});

const PROFILE = {
  id: 'cust-1',
  phone: '+15555550100',
  displayName: 'Ada',
};

const AUTH_RESPONSE = {
  accessToken: 'customer-jwt',
  tokenType: 'Bearer',
  expiresIn: 2_592_000,
  customer: PROFILE,
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('useCustomerAuth — cross-origin bearer fallback', () => {
  it('persists the access token after a successful login', async () => {
    mocks.isCrossOriginApi.mockReturnValue(true);
    mocks.fetchMe.mockRejectedValue(new Error('401'));
    mocks.verifyOtp.mockResolvedValue(AUTH_RESPONSE);

    const { result } = renderHook(() => useCustomerAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      const outcome = await result.current.login('+15555550100', '123456');
      expect(outcome.ok).toBe(true);
    });

    expect(mocks.setCustomerToken).toHaveBeenCalledWith('customer-jwt');
  });

  it('clears the stored token when the bootstrap session check fails', async () => {
    mocks.isCrossOriginApi.mockReturnValue(true);
    mocks.fetchMe.mockRejectedValue(new Error('401'));

    const { result } = renderHook(() => useCustomerAuth());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mocks.setCustomerToken).toHaveBeenCalledWith(null);
  });

  it('clears the stored token on logout', async () => {
    mocks.isCrossOriginApi.mockReturnValue(true);
    mocks.fetchMe.mockResolvedValue(PROFILE);
    mocks.logout.mockResolvedValue(undefined);

    const { result } = renderHook(() => useCustomerAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.logout();
    });

    expect(mocks.setCustomerToken).toHaveBeenCalledWith(null);
  });
});

describe('useCustomerAuth — same-origin client token caching', () => {
  it('caches the access token in localStorage on login and clears it on logout', async () => {
    mocks.isCrossOriginApi.mockReturnValue(false);
    mocks.fetchMe.mockRejectedValue(new Error('401'));
    mocks.verifyOtp.mockResolvedValue(AUTH_RESPONSE);
    mocks.logout.mockResolvedValue(undefined);

    const { result } = renderHook(() => useCustomerAuth());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.login('+15555550100', '123456');
    });
    expect(mocks.setCustomerToken).toHaveBeenCalledWith('customer-jwt');

    await act(async () => {
      await result.current.logout();
    });
    expect(mocks.setCustomerToken).toHaveBeenCalledWith(null);
  });
});
