import { useCallback, useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import {
  fetchMyBusiness,
  logoutBusiness,
  registerBusiness,
  requestBusinessOtp,
  verifyBusinessOtp,
} from '@/lib/api/endpoints';
import { getBusinessToken, setBusinessToken } from '@/lib/api/client';

type Business = components['schemas']['Business'];
type BusinessAuthResponse = components['schemas']['BusinessAuthResponse'];
type BusinessRegisterRequest = components['schemas']['BusinessRegisterRequest'];

export interface BusinessAuthState {
  /** Authenticated business (+ its queues), null until OTP login/register succeeds. */
  business: Business | null;
  /** True only while the initial cached-token check is in flight. */
  loading: boolean;
  /** Human-readable reason for the last auth failure, null on success. */
  error: string | null;
}

/**
 * Passwordless OTP auth for business owners on the operator dashboard.
 *
 * OTP verification or registration issues a bearer JWT cached client-side in
 * `localStorage` (`queup.businessToken`). Every owner-only API call attaches
 * it via `apiFetchAuthenticated`.
 */
export function useBusinessAuth() {
  const [state, setState] = useState<BusinessAuthState>({
    business: null,
    loading: true,
    error: null,
  });

  // Bootstrap: if a cached token exists, re-validate it and hydrate the business.
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      if (!getBusinessToken()) {
        if (!cancelled) {
          setState((prev) => ({ ...prev, loading: false }));
        }
        return;
      }
      try {
        const business = await fetchMyBusiness();
        if (!cancelled) {
          setState({ business, loading: false, error: null });
        }
      } catch {
        setBusinessToken(null);
        if (!cancelled) {
          setState({ business: null, loading: false, error: null });
        }
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearError = useCallback(() => {
    setState((prev) => (prev.error === null ? prev : { ...prev, error: null }));
  }, []);

  /** Request a one-time OTP for a business owner phone number. */
  const sendOtp = useCallback(
    async (phone: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, error: null }));
      try {
        await requestBusinessOtp({ phone });
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not send the code';
        setState((prev) => ({ ...prev, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  /** Verify the owner OTP and establish the business session. */
  const verifyOtp = useCallback(
    async (
      phone: string,
      code: string,
    ): Promise<{ ok: true; auth: BusinessAuthResponse } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, error: null }));
      try {
        const auth = await verifyBusinessOtp({ phone, code });
        setBusinessToken(auth.accessToken);
        setState({ business: auth.business, loading: false, error: null });
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not verify the code';
        setState((prev) => ({ ...prev, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  const register = useCallback(
    async (
      body: BusinessRegisterRequest,
    ): Promise<{ ok: true; auth: BusinessAuthResponse } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, error: null }));
      try {
        const auth = await registerBusiness(body);
        setBusinessToken(auth.accessToken);
        setState({ business: auth.business, loading: false, error: null });
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not create the account';
        setState((prev) => ({ ...prev, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  const logout = useCallback(() => {
    logoutBusiness().catch(() => undefined);
    setBusinessToken(null);
    setState({ business: null, loading: false, error: null });
  }, []);

  return { ...state, sendOtp, verifyOtp, register, logout, clearError };
}
