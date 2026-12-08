import { useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { buildApiUrl, isCrossOriginApi } from '@/lib/api/client';
import { connectSse, type SseConnectionState } from '@/lib/sse';

type QueueSnapshot = components['schemas']['QueueSnapshot'];
type PublicQueueToken = components['schemas']['PublicQueueToken'];

export interface QueueStreamState {
  /** Latest full queue snapshot, null until the first event arrives. */
  snapshot: QueueSnapshot | null;
  /** The customer's own token as reported in recent snapshot events. */
  myToken: PublicQueueToken | null;
  /** Whether the EventSource connection is currently open. */
  connected: boolean;
  /** Human-readable status for the "LIVE"/"reconnecting" pill. */
  connectionState: SseConnectionState;
}

/**
 * Subscribe to the queue live stream (`/queues/{id}/stream`).
 *
 * The stream emits `queue.snapshot` (QueueSnapshot) on every state change and a
 * `ping` heartbeat every 15s. Customer sessions authenticate via the HttpOnly
 * cookie (EventSource). Pass `token` (the business bearer JWT) when the stream
 * runs inside the owner dashboard, where `EventSource` cannot send headers.
 *
 * The returned `myToken` is the snapshot's customer-scoped token — the server
 * only includes it when a customer principal is present.
 */
export function useQueueStream(queueId: string | null, token?: string | null): QueueStreamState {
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<SseConnectionState>('connecting');

  useEffect(() => {
    if (!queueId) {
      setSnapshot(null);
      setConnectionState('connecting');
      return undefined;
    }

    const handle = connectSse({
      url: buildApiUrl(`/queues/${encodeURIComponent(queueId)}/stream`),
      eventName: 'queue.snapshot',
      token,
      // Cookie transport (no bearer token) needs credentials when the API is on
      // another origin; the business fetch transport carries the bearer instead.
      withCredentials: token ? undefined : isCrossOriginApi(),
      onEvent: (payload) => {
        setSnapshot(payload as QueueSnapshot);
      },
      onStateChange: setConnectionState,
    });

    return () => handle.close();
  }, [queueId, token]);

  const myToken = snapshot?.myToken ?? null;

  return { snapshot, myToken, connected: connectionState === 'connected', connectionState };
}
