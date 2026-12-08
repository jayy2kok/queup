import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CUSTOMER_TOKEN_KEY = 'queup.customerToken';

type ClientModule = typeof import('./client');

/** Loads a fresh client module so `import.meta.env.VITE_API_BASE_URL` is re-read. */
async function loadClient(apiBaseUrl = ''): Promise<ClientModule> {
  vi.stubEnv('VITE_API_BASE_URL', apiBaseUrl);
  vi.resetModules();
  return import('./client');
}

/** Minimal Response stand-in — jsdom does not provide the fetch Response class. */
function responseStub(payload: unknown, status = 200) {
  const text = payload === undefined ? '' : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    json: async () => payload,
    text: async () => text,
  };
}

function installFetch(payload: unknown = { ok: true }) {
  const fetchMock = vi.fn().mockResolvedValue(responseStub(payload));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function requestHeaders(fetchMock: ReturnType<typeof vi.fn>): Headers {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return new Headers(init.headers);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('buildApiUrl / isCrossOriginApi', () => {
  it('keeps URLs origin-relative when VITE_API_BASE_URL is empty', async () => {
    const client = await loadClient('');

    expect(client.isCrossOriginApi()).toBe(false);
    expect(client.buildApiUrl('/auth/me')).toBe('/api/v1/auth/me');
    expect(client.buildApiUrl('auth/me')).toBe('/api/v1/auth/me');
  });

  it('prefixes the API origin and trims trailing slashes when configured', async () => {
    const client = await loadClient('https://api.example.com///');

    expect(client.isCrossOriginApi()).toBe(true);
    expect(client.buildApiUrl('/auth/me')).toBe('https://api.example.com/api/v1/auth/me');
    expect(client.buildApiUrl('auth/me')).toBe('https://api.example.com/api/v1/auth/me');
  });
});

describe('customer token storage', () => {
  it('persists, reads and clears the token under queup.customerToken', async () => {
    const client = await loadClient('https://api.example.com');

    expect(client.getCustomerToken()).toBeNull();
    client.setCustomerToken('jwt-123');
    expect(client.getCustomerToken()).toBe('jwt-123');
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBe('jwt-123');

    client.setCustomerToken(null);
    expect(client.getCustomerToken()).toBeNull();
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeNull();
  });

  it('never throws in restricted storage contexts', async () => {
    const client = await loadClient('https://api.example.com');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    expect(() => client.setCustomerToken('jwt-123')).not.toThrow();
    expect(client.getCustomerToken()).toBeNull();
  });
});

describe('apiFetch credentials and authorization', () => {
  it('uses same-origin credentials and attaches the cached customer bearer token', async () => {
    const client = await loadClient('');
    client.setCustomerToken('stored-token');
    const fetchMock = installFetch();

    await client.apiFetch('/auth/me');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/auth/me');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('same-origin');
    expect(requestHeaders(fetchMock).get('Authorization')).toBe('Bearer stored-token');
  });

  it('uses same-origin credentials with no Authorization header when no token is cached', async () => {
    const client = await loadClient('');
    const fetchMock = installFetch();

    await client.apiFetch('/auth/me');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('same-origin');
    expect(requestHeaders(fetchMock).get('Authorization')).toBeNull();
  });

  it('uses cross-origin credentials and attaches the stored customer bearer token', async () => {
    const client = await loadClient('https://api.example.com');
    client.setCustomerToken('jwt-123');
    const fetchMock = installFetch({ id: 'token-1' });

    await client.apiFetch('/tokens/token-1');

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/api/v1/tokens/token-1');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('include');
    expect(requestHeaders(fetchMock).get('Authorization')).toBe('Bearer jwt-123');
  });

  it('lets an explicit business bearer token win over the customer fallback', async () => {
    const client = await loadClient('https://api.example.com');
    client.setCustomerToken('customer-jwt');
    client.setBusinessToken('business-jwt');
    const fetchMock = installFetch({ id: 'biz-1' });

    await client.apiFetchAuthenticated('/businesses/me');

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/api/v1/businesses/me');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('include');
    expect(requestHeaders(fetchMock).get('Authorization')).toBe('Bearer business-jwt');
  });

  it('does not fall back to the customer token when the business token is missing', async () => {
    const client = await loadClient('https://api.example.com');
    client.setCustomerToken('customer-jwt');
    const fetchMock = installFetch({ id: 'biz-1' });

    await client.apiFetchAuthenticated('/businesses/me');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestHeaders(fetchMock).get('Authorization')).toBeNull();
  });

  it('clears the cached customer token on a 401', async () => {
    const client = await loadClient('');
    client.setCustomerToken('stale-jwt');
    const fetchMock = vi
      .fn()
      .mockResolvedValue(responseStub({ code: 'UNAUTHENTICATED', message: 'expired' }, 401));
    vi.stubGlobal('fetch', fetchMock);

    await expect(client.apiFetch('/auth/me')).rejects.toMatchObject({ status: 401 });

    expect(client.getCustomerToken()).toBeNull();
    expect(window.localStorage.getItem(CUSTOMER_TOKEN_KEY)).toBeNull();
  });
});
