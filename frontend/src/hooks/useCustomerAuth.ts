import { useCallback, useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { fetchMe, logout, requestOtp, updateMe, verifyOtp } from '@/lib/api/endpoints';
import { setCustomerToken } from '@/lib/api/client';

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
 * The verified access token is cached client-side in `localStorage`
 * (`queup.customerToken`) alongside the HttpOnly `queup_session` cookie so
 * returning customers stay verified across reloads and origins.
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
          setCustomerToken(null);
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
        setCustomerToken(auth.accessToken);
        const resolvedName = displayName || auth.customer.displayName || '';
        setState((prev) => ({
          ...prev,
          customer: auth.customer,
          loading: false,
          error: null,
          rememberedName: resolvedName || prev.rememberedName,
        }));
        if (resolvedName) {
          try {
            window.localStorage.setItem(REMEMBERED_NAME_KEY, resolvedName);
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

  const updateDisplayName = useCallback(
    async (
      displayName: string,
    ): Promise<{ ok: true; auth: AuthResponse } | { ok: false; error: string }> => {
      try {
        const trimmed = displayName.trim();
        const auth = await updateMe({ displayName: trimmed });
        setCustomerToken(auth.accessToken);
        const resolvedName = auth.customer.displayName ?? '';
        setState((prev) => ({
          ...prev,
          customer: auth.customer,
          error: null,
          rememberedName: resolvedName,
        }));
        try {
          if (resolvedName) {
            window.localStorage.setItem(REMEMBERED_NAME_KEY, resolvedName);
          } else {
            window.localStorage.removeItem(REMEMBERED_NAME_KEY);
          }
        } catch {
          // Storage unavailable — in-memory state is already updated.
        }
        return { ok: true, auth };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not update your name';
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
    setCustomerToken(null);
    try {
      // Forget the remembered name too — a shared device shouldn't offer the
      // previous customer's name for one-tap joins after they sign out.
      window.localStorage.removeItem(REMEMBERED_NAME_KEY);
    } catch {
      // Storage unavailable — the in-memory state is cleared regardless.
    }
    setState({ customer: null, loading: false, error: null, rememberedName: '' });
  }, []);

  return { ...state, login, sendOtp, updateDisplayName, logout: logoutNow, setRememberedName };
}
