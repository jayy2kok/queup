import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectSse } from './sse';

const mocks = vi.hoisted(() => ({
  isCrossOriginApi: vi.fn<() => boolean>(() => false),
}));

vi.mock('./api/client', () => ({
  isCrossOriginApi: mocks.isCrossOriginApi,
}));

/** Records constructor options so tests can assert cookie behaviour. */
class MockEventSource {
  static instances: MockEventSource[] = [];

  readonly url: string;

  readonly options?: { withCredentials?: boolean };

  onopen: (() => void) | null = null;

  onerror: (() => void) | null = null;

  closed = false;

  private listeners = new Map<string, (event: { data: string }) => void>();

  constructor(url: string, options?: { withCredentials?: boolean }) {
    this.url = url;
    this.options = options;
    MockEventSource.instances.push(this);
  }

  addEventListener(name: string, handler: (event: { data: string }) => void) {
    this.listeners.set(name, handler);
  }

  emit(name: string, data: string) {
    const handler = this.listeners.get(name);
    if (handler) {
      handler({ data });
    }
  }

  close() {
    this.closed = true;
  }
}

/** Minimal streaming Response stand-in for the fetch transport. */
function streamResponse(chunks: string[], status = 200) {
  let index = 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader: () => ({
        read: async () => {
          if (index >= chunks.length) {
            return { done: true, value: undefined };
          }
          const value = new TextEncoder().encode(chunks[index]);
          index += 1;
          return { done: false, value };
        },
      }),
    },
  };
}

beforeEach(() => {
  MockEventSource.instances = [];
  mocks.isCrossOriginApi.mockReturnValue(false);
  vi.stubGlobal('EventSource', MockEventSource);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('connectSse — cookie transport', () => {
  it('stays cookie-less by default even for a cross-origin API', () => {
    mocks.isCrossOriginApi.mockReturnValue(true);

    const handle = connectSse({
      url: 'https://api.example.com/api/v1/tv/shop/stream',
      eventName: 'tv.snapshot',
      onEvent: vi.fn(),
    });

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].options).toBeUndefined();
    handle.close();
  });

  it('forwards withCredentials when the caller opts into cookies', () => {
    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'queue.snapshot',
      withCredentials: true,
      onEvent: vi.fn(),
    });

    expect(MockEventSource.instances[0].options).toEqual({ withCredentials: true });
    handle.close();
  });

  it('dispatches multiple named events alongside the primary event', () => {
    const onStatus = vi.fn();
    const onSwap = vi.fn();

    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'token.status',
      onEvent: onStatus,
      events: {
        'token.swap': onSwap,
      },
    });

    const source = MockEventSource.instances[0];
    source.emit('token.status', JSON.stringify({ status: 'CALLED', tokenId: 't1' }));
    source.emit('token.swap', JSON.stringify({ role: 'TARGET', status: 'REQUESTING' }));
    source.emit('other', JSON.stringify({ ignored: true }));

    expect(onStatus).toHaveBeenCalledWith({ status: 'CALLED', tokenId: 't1' });
    expect(onSwap).toHaveBeenCalledWith({ role: 'TARGET', status: 'REQUESTING' });
    expect(onStatus).toHaveBeenCalledTimes(1);
    expect(onSwap).toHaveBeenCalledTimes(1);
    handle.close();
  });
});

describe('connectSse — bearer transport', () => {
  it('parses frames terminated with CRLF and emits the named event', async () => {
    const onEvent = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          streamResponse([
            'event: queue.snapshot\r\ndata: {"peopleAhead":2}\r\n\r\n',
            'event: other\r\ndata: {"ignored":true}\r\n\r\n',
          ]),
        ),
    );

    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'queue.snapshot',
      token: 'jwt-123',
      onEvent,
    });

    await vi.waitFor(() => expect(onEvent).toHaveBeenCalledWith({ peopleAhead: 2 }));
    expect(onEvent).toHaveBeenCalledTimes(1);
    handle.close();
  });

  it('dispatches additional named events on the bearer transport', async () => {
    const onStatus = vi.fn();
    const onSwap = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          streamResponse([
            'event: token.status\r\ndata: {"status":"CALLED","tokenId":"t1"}\r\n\r\n',
            'event: token.swap\r\ndata: {"role":"REQUESTER","status":"ACCEPTED","tokenCode":"A-021"}\r\n\r\n',
            'event: other\r\ndata: {"ignored":true}\r\n\r\n',
          ]),
        ),
    );

    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'token.status',
      token: 'jwt-123',
      onEvent: onStatus,
      events: {
        'token.swap': onSwap,
      },
    });

    await vi.waitFor(() => expect(onStatus).toHaveBeenCalledTimes(1));
    expect(onStatus).toHaveBeenCalledWith({ status: 'CALLED', tokenId: 't1' });
    expect(onSwap).toHaveBeenCalledWith({
      role: 'REQUESTER',
      status: 'ACCEPTED',
      tokenCode: 'A-021',
    });
    expect(onSwap).toHaveBeenCalledTimes(1);
    handle.close();
  });

  it('resets the reconnect backoff after a stream opens', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(streamResponse([]))
      .mockResolvedValue(streamResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'queue.snapshot',
      token: 'jwt-123',
      onEvent: vi.fn(),
    });

    // First attempt fails immediately and schedules the first retry at 1500ms.
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // The second attempt opens then hits EOF; because `attempt` was reset the
    // next retry is 1500ms, not 3000ms.
    await vi.advanceTimersByTimeAsync(1500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    handle.close();
  });

  it.each([401, 403, 404])('stops reconnecting after a terminal %i response', async (status) => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(streamResponse([], status));
    vi.stubGlobal('fetch', fetchMock);
    const onStateChange = vi.fn();

    const handle = connectSse({
      url: '/api/v1/queues/q1/stream',
      eventName: 'queue.snapshot',
      token: 'jwt-123',
      onEvent: vi.fn(),
      onStateChange,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onStateChange).toHaveBeenCalledWith('reconnecting');

    // No amount of elapsed time triggers a retry loop.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    handle.close();
  });
});
