/**
 * Typed fetch wrapper for the QueUp API.
 *
 * Paths are always relative to this origin (`/api/v1/...`), so the same build
 * works behind the Nginx reverse proxy in production and the Vite dev proxy
 * locally. Session cookies are sent same-origin by the browser.
 */

const API_BASE_PATH = '/api/v1';

export type ApiErrorCode =
  'GEOFENCE_OUT_OF_RANGE' | 'ACTIVE_TOKEN_EXISTS' | 'TOO_MANY_REQUESTS' | 'UNKNOWN_ERROR';

/** Mirrors the OpenAPI ErrorResponse payload. */
interface ErrorPayload {
  code?: string;
  message?: string;
}

export class ApiError extends Error {
  readonly status: number;

  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function buildUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_PATH}${normalizedPath}`;
}

function defaultCodeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 403:
      return 'GEOFENCE_OUT_OF_RANGE';
    case 409:
      return 'ACTIVE_TOKEN_EXISTS';
    case 429:
      return 'TOO_MANY_REQUESTS';
    default:
      return 'UNKNOWN_ERROR';
  }
}

function resolveCode(status: number, code: string | undefined): ApiErrorCode {
  if (
    code === 'GEOFENCE_OUT_OF_RANGE' ||
    code === 'ACTIVE_TOKEN_EXISTS' ||
    code === 'TOO_MANY_REQUESTS'
  ) {
    return code;
  }

  return defaultCodeForStatus(status);
}

/**
 * Sends a request to the QueUp API and parses the JSON response.
 *
 * @throws {ApiError} when the API responds with a non-2xx status.
 */
export async function apiFetch<TResponse>(
  path: string,
  init: RequestInit = {},
): Promise<TResponse> {
  const headers = new Headers(init.headers);

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  if (init.body !== undefined && init.body !== null && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(buildUrl(path), {
    ...init,
    credentials: 'same-origin',
    headers,
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as ErrorPayload;

    throw new ApiError(
      response.status,
      resolveCode(response.status, payload.code),
      payload.message ?? response.statusText,
    );
  }

  if (response.status === 204) {
    return undefined as unknown as TResponse;
  }

  const data = (await response.json()) as TResponse;

  return data;
}
