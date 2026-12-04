import { useCallback, useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { fetchMyBusiness, loginBusiness, registerBusiness } from '@/lib/api/endpoints';
import { getBusinessToken, setBusinessToken } from '@/lib/api/client';

type Business = components['schemas']['Business'];
type BusinessAuthResponse = components['schemas']['BusinessAuthResponse'];
type LoginRequest = components['schemas']['LoginRequest'];
type BusinessRegisterRequest = components['schemas']['BusinessRegisterRequest'];

export interface BusinessAuthState {
  /** Authenticated business (+ its queues), null until login/register succeeds. */
  business: Business | null;
  /** True while the initial token check or a login/register request is in flight. */
  loading: boolean;
  /** Machine-readable reason for the last auth failure, null on success. */
  error: string | null;
}

/**
 * Business owner auth for the operator dashboard.
 *
 * Unlike the customer OTP flow (HttpOnly cookie), business login/registration
 * returns a bearer JWT that the dashboard persists in localStorage (see
 * `client.getBusinessToken`). Every owner-only API call attaches it via
 * `apiFetchAuthenticated`.
 */
export function useBusinessAuth() {
  const [state, setState] = useState<BusinessAuthState>({
    business: null,
    loading: true,
    error: null,
  });

  // Bootstrap: if a stored token exists, re-validate it and hydrate the business.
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

    // bootstrap is internally exception-safe; no .catch needed.
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(
    async (
      credentials: LoginRequest,
    ): Promise<{ ok: true; auth: BusinessAuthResponse } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const auth = await loginBusiness(credentials);
        setBusinessToken(auth.accessToken);
        setState({ business: auth.business, loading: false, error: null });
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid email or password';
        setState((prev) => ({ ...prev, loading: false, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  const register = useCallback(
    async (
      body: BusinessRegisterRequest,
    ): Promise<{ ok: true; auth: BusinessAuthResponse } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const auth = await registerBusiness(body);
        setBusinessToken(auth.accessToken);
        setState({ business: auth.business, loading: false, error: null });
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not create the account';
        setState((prev) => ({ ...prev, loading: false, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  const logout = useCallback(() => {
    setBusinessToken(null);
    setState({ business: null, loading: false, error: null });
  }, []);

  return { ...state, login, register, logout };
}
