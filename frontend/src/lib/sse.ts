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
  /** Send cookies on the `EventSource` transport (implied when cross-origin). */
  withCredentials?: boolean;
  /** Callback for every parsed payload of `eventName`. */
  onEvent: (payload: unknown) => void;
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

function openEventSourceStream(options: ConnectSseOptions): SseHandle {
  const source =
    options.withCredentials || isCrossOriginApi()
      ? new EventSource(options.url, { withCredentials: true })
      : new EventSource(options.url);

  source.onopen = () => options.onStateChange?.('connected');
  source.onerror = () => options.onStateChange?.('reconnecting');

  source.addEventListener(options.eventName, (event) => {
    try {
      options.onEvent(JSON.parse(event.data as string));
    } catch {
      // Malformed frame — ignore; the heartbeat keeps the stream alive.
    }
  });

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

  const handleFrame = (frame: string) => {
    let eventName = 'message';
    const dataParts: string[] = [];
    frame.split('\n').forEach((line) => {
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
    if (eventName === options.eventName && dataParts.length > 0) {
      try {
        options.onEvent(JSON.parse(dataParts.join('\n')));
      } catch {
        // Malformed payload — skip.
      }
    }
  };

  async function connect(attempt: number) {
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
      retryTimer = setTimeout(() => {
        connect(attempt + 1);
      }, delay);
    };

    try {
      const response = await fetch(options.url, {
        headers,
        credentials: isCrossOriginApi() ? 'include' : 'same-origin',
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        throw new Error('Stream unavailable');
      }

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
        const frames = buffer.split('\n\n');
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

  connect(0);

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
