import { useCallback, useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { fetchMe, logout, requestOtp, verifyOtp } from '@/lib/api/endpoints';
import { isCrossOriginApi, setCustomerToken } from '@/lib/api/client';

type CustomerProfile = components['schemas']['CustomerProfile'];
type AuthResponse = components['schemas']['AuthResponse'];

const REMEMBERED_NAME_KEY = 'queup.displayName';

export interface CustomerAuthState {
  /** Verified customer profile, null until verification succeeds. */
  customer: CustomerProfile | null;
  /** True while a token check/verification request is in flight. */
  loading: boolean;
  /** Machine-readable reason for the last auth failure, null on success. */
  error: string | null;
  /** The display name the customer saved for one-tap joins (local only). */
  rememberedName: string;
}

/**
 * Customer OTP auth — the queup one-time-login flow.
 *
 * Auth is HttpOnly-cookie based (see `endpoints.requestOtp`/`verifyOtp`). In a
 * same-origin build the access token never touches localStorage. Cross-origin
 * builds (Vercel -> Coolify) additionally mirror the access token to
 * localStorage (`queup.customerToken`) as a bearer fallback for browsers that
 * block third-party cookies. The remembered name for one-tap joins is the only
 * other customer data kept in localStorage.
 */
export function useCustomerAuth() {
  const [state, setState] = useState<CustomerAuthState>({
    customer: null,
    loading: true,
    error: null,
    rememberedName: '',
  });

  // One-time bootstrap: restore the locally remembered name and check whether a
  // verified session already exists.
  useEffect(() => {
    let cancelled = false;
    // Read the remembered display name synchronously so one-tap joins don't wait
    // on the network; it is the only customer data kept outside the HttpOnly cookie.
    let rememberedName = '';
    try {
      rememberedName = window.localStorage.getItem(REMEMBERED_NAME_KEY) ?? '';
    } catch {
      // Storage unavailable — start with an empty remembered name.
    }
    setState((prev) => ({ ...prev, rememberedName }));

    async function bootstrap() {
      try {
        const profile = await fetchMe();
        if (!cancelled) {
          setState((prev) => ({ ...prev, customer: profile, loading: false }));
        }
      } catch {
        if (!cancelled) {
          if (isCrossOriginApi()) {
            setCustomerToken(null);
          }
          setState((prev) => ({ ...prev, customer: null, loading: false }));
        }
      }
    }

    // bootstrap is internally exception-safe; no .catch needed.
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const setRememberedName = useCallback((name: string) => {
    setState((prev) => ({ ...prev, rememberedName: name }));
  }, []);

  /** Request a one-time OTP for a phone number. */
  const sendOtp = useCallback(
    async (phone: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      try {
        await requestOtp({ phone });
        setState((prev) => ({ ...prev, loading: false }));
        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not send the code';
        setState((prev) => ({ ...prev, loading: false, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  /** Verify the OTP and establish the session. */
  const login = useCallback(
    async (
      phone: string,
      code: string,
      displayName?: string,
    ): Promise<{ ok: true; auth: AuthResponse } | { ok: false; error: string }> => {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const body: components['schemas']['OtpVerifyRequest'] = {
          phone,
          code,
          displayName: displayName || undefined,
        };
        const auth = await verifyOtp(body);
        if (isCrossOriginApi()) {
          setCustomerToken(auth.accessToken);
        }
        setState((prev) => ({
          ...prev,
          customer: auth.customer,
          loading: false,
          error: null,
          rememberedName: displayName ?? prev.rememberedName,
        }));
        if (displayName) {
          try {
            window.localStorage.setItem(REMEMBERED_NAME_KEY, displayName);
          } catch {
            // Storage unavailable — remember for this session only.
          }
        }
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Incorrect code';
        setState((prev) => ({ ...prev, loading: false, error: message }));
        return { ok: false, error: message };
      }
    },
    [],
  );

  const logoutNow = useCallback(async () => {
    try {
      await logout();
    } catch {
      // Best-effort: clear local state even if the server call fails.
    }
    if (isCrossOriginApi()) {
      setCustomerToken(null);
    }
    try {
      // Forget the remembered name too — a shared device shouldn't offer the
      // previous customer's name for one-tap joins after they sign out.
      window.localStorage.removeItem(REMEMBERED_NAME_KEY);
    } catch {
      // Storage unavailable — the in-memory state is cleared regardless.
    }
    setState({ customer: null, loading: false, error: null, rememberedName: '' });
  }, []);

  return { ...state, login, sendOtp, logout: logoutNow, setRememberedName };
}
