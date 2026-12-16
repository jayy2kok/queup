/**
 * Server-Sent Events plumbing for queup.
 *
 * Two transports, one hook surface:
 *  - `EventSource` when no token is given — the customer PWA and TV board. The
 *    browser attaches the HttpOnly `queup_session` cookie; auto-reconnect and
 *    `Last-Event-ID` are built in.
 *  - a fetch + ReadableStream reader when a bearer token is given — the business
 *    dashboard, whose owner session is a bearer JWT that `EventSource` cannot
 *    send (no header support). Implements reconnect with backoff and replays
 *    `Last-Event-ID` the same way the contract expects.
 */
import { isCrossOriginApi } from './api/client';

export type SseConnectionState = 'connected' | 'connecting' | 'reconnecting';

export interface ConnectSseOptions {
  /** Absolute or origin-relative stream URL, e.g. `/api/v1/queues/{id}/stream`. */
  url: string;
  /** Named SSE event to listen for (e.g. `queue.snapshot`, `tv.snapshot`). */
  eventName: string;
  /** Business bearer token; when present the stream is opened with fetch + header. */
  token?: string | null;
  /** Send cookies on the `EventSource` transport (customer queue stream only). */
  withCredentials?: boolean;
  /** Callback for every parsed payload of `eventName`. */
  onEvent: (payload: unknown) => void;
  /**
   * Additional named events to subscribe to on the same connection, each invoked
   * with its parsed JSON payload. Additive to `eventName`/`onEvent` — existing
   * single-event callers are unaffected.
   */
  events?: Record<string, (payload: unknown) => void>;
  /** Optional connection-state observer (for "LIVE" / "reconnecting…" pills). */
  onStateChange?: (state: SseConnectionState) => void;
}

export interface SseHandle {
  close: () => void;
}

const FALLBACK_DELAY_MS = 1500;
const MAX_BACKOFF_MS = 8000;

/* ------------------------------------------------------------------ */
/* Cookie transport (EventSource)                                      */
/* ------------------------------------------------------------------ */

/** Parse a raw `data:` frame and hand it to the matching listener; malformed frames are ignored. */
function dispatchFrame(rawData: string, handler: (payload: unknown) => void): void {
  try {
    handler(JSON.parse(rawData));
  } catch {
    // Malformed frame — ignore; the heartbeat keeps the stream alive.
  }
}

function openEventSourceStream(options: ConnectSseOptions): SseHandle {
  // Cookie transport only sends credentials when the caller opts in. The TV
  // board is public and must stay cookie-less, so `isCrossOriginApi()` must not
  // force `withCredentials` here; `useQueueStream` opts in when the customer
  // stream relies on the HttpOnly cookie.
  const source = options.withCredentials
    ? new EventSource(options.url, { withCredentials: true })
    : new EventSource(options.url);

  source.onopen = () => options.onStateChange?.('connected');
  source.onerror = () => options.onStateChange?.('reconnecting');

  source.addEventListener(options.eventName, (event) => {
    dispatchFrame(event.data as string, options.onEvent);
  });

  if (options.events) {
    Object.entries(options.events).forEach(([name, handler]) => {
      source.addEventListener(name, (event) => {
        dispatchFrame(event.data as string, handler);
      });
    });
  }

  return {
    close: () => source.close(),
  };
}

/* ------------------------------------------------------------------ */
/* Bearer transport (fetch + ReadableStream)                           */
/* ------------------------------------------------------------------ */

function openTokenStream(options: ConnectSseOptions): SseHandle {
  let closed = false;
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let lastEventId: string | null = null;
  let attempt = 0;

  const handleFrame = (frame: string) => {
    let eventName = 'message';
    const dataParts: string[] = [];
    frame.split(/\r?\n/).forEach((line) => {
      if (line.startsWith(':')) {
        return; // comment / heartbeat
      }
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('id:')) {
        lastEventId = line.slice('id:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataParts.push(line.slice('data:'.length).trimStart());
      }
    });
    if (dataParts.length === 0) {
      return;
    }
    const rawData = dataParts.join('\n');
    if (eventName === options.eventName) {
      dispatchFrame(rawData, options.onEvent);
      return;
    }
    const handler = options.events?.[eventName];
    if (handler) {
      dispatchFrame(rawData, handler);
    }
  };

  async function connect() {
    if (closed) {
      return;
    }
    controller = new AbortController();
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
      Authorization: `Bearer ${options.token}`,
    };
    if (lastEventId) {
      headers['Last-Event-ID'] = lastEventId;
    }

    const scheduleReconnect = () => {
      if (closed) {
        return;
      }
      options.onStateChange?.('reconnecting');
      const delay = Math.min(FALLBACK_DELAY_MS * 2 ** attempt, MAX_BACKOFF_MS);
      attempt += 1;
      retryTimer = setTimeout(() => {
        connect();
      }, delay);
    };

    try {
      const response = await fetch(options.url, {
        headers,
        credentials: isCrossOriginApi() ? 'include' : 'same-origin',
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        // Terminal auth/not-found responses will not recover by retrying. Park
        // on `reconnecting` and stop, instead of hammering the API in a loop.
        options.onStateChange?.('reconnecting');
        return;
      }
      if (!response.ok || !response.body) {
        throw new Error('Stream unavailable');
      }

      // A successful open resets the backoff so a later drop reconnects quickly
      // rather than inheriting the delay of an earlier failure streak.
      attempt = 0;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      options.onStateChange?.('connected');

      // Drain the stream one chunk at a time. The loop exits on EOF or when
      // `close()` flips `closed` (aborting the fetch); keeping it a loop instead
      // of a self-recursive `step()` avoids an unbounded promise chain.
      while (!closed) {
        // Frame chunks are inherently sequential — a later read depends on the
        // previous frame boundary, so they cannot be parallelized.
        // eslint-disable-next-line no-await-in-loop
        const { done, value } = await reader.read();
        if (done) {
          scheduleReconnect();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        frames.forEach(handleFrame);
      }
    } catch (err) {
      if (closed) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return; // close() cancelled the fetch; no reconnect.
      }
      scheduleReconnect();
    }
  }

  connect();

  return {
    close: () => {
      closed = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
      }
      controller?.abort();
    },
  };
}

/**
 * Open an SSE stream. Returns a handle with `close()`; calling `close()`
 * stops reconnection. The caller is expected to call `close()` on unmount.
 */
export function connectSse(options: ConnectSseOptions): SseHandle {
  return options.token ? openTokenStream(options) : openEventSourceStream(options);
}
