import { useEffect, useState } from 'react';
import type { components } from '@/lib/api/schema';
import { buildApiUrl } from '@/lib/api/client';
import { connectSse, type SseConnectionState } from '@/lib/sse';

type TvSnapshot = components['schemas']['TvSnapshot'];

export interface TvStreamState {
  /** Latest PII-masked board snapshot, null until the first event arrives. */
  snapshot: TvSnapshot | null;
  /** Whether the EventSource connection is currently open. */
  connected: boolean;
  connectionState: SseConnectionState;
}

/**
 * Subscribe to the public PII-masked TV board stream (`/tv/{slug}/stream`).
 * Emits `tv.snapshot` (TvSnapshot) on every board change plus a 15s ping heartbeat.
 * The stream is public, so it always uses cookie-less `EventSource`.
 */
export function useTvStream(slug: string | null): TvStreamState {
  const [snapshot, setSnapshot] = useState<TvSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<SseConnectionState>('connecting');

  useEffect(() => {
    if (!slug) {
      setSnapshot(null);
      setConnectionState('connecting');
      return undefined;
    }

    const handle = connectSse({
      url: buildApiUrl(`/tv/${encodeURIComponent(slug)}/stream`),
      eventName: 'tv.snapshot',
      onEvent: (payload) => {
        setSnapshot(payload as TvSnapshot);
      },
      onStateChange: setConnectionState,
    });

    return () => handle.close();
  }, [slug]);

  return { snapshot, connected: connectionState === 'connected', connectionState };
}
