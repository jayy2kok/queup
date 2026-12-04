import { useCallback, useState } from 'react';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export type GeolocationErrorKind = 'unsupported' | 'permission-denied' | 'unavailable' | 'timeout';

/** Map a browser geolocation error code to the semantic kind used by geo-fence UI. */
export function kindFromCode(err: GeolocationPositionError): GeolocationErrorKind {
  if (err.code === err.PERMISSION_DENIED) {
    return 'permission-denied';
  }
  if (err.code === err.TIMEOUT) {
    return 'timeout';
  }
  return 'unavailable';
}

export interface GeolocationState {
  coords: Coordinates | null;
  error: { kind: GeolocationErrorKind; message: string } | null;
  /** True while a position lookup is in flight. */
  isLocating: boolean;
}

/**
 * A browser-geolocation helper used by customer join/geo-fence flows.
 *
 * Exposes a `locate()` action (tied to a user gesture so the browser permission
 * prompt is acceptable) rather than auto-locating on mount.
 */
export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({
    coords: null,
    error: null,
    isLocating: false,
  });

  const locate = useCallback((): Promise<Coordinates | null> => {
    if (typeof navigator === 'undefined' || typeof navigator.geolocation === 'undefined') {
      setState({
        coords: null,
        error: { kind: 'unsupported', message: 'Geolocation is not supported' },
        isLocating: false,
      });
      return Promise.resolve(null);
    }

    setState((prev) => ({ ...prev, isLocating: true, error: null }));

    return new Promise<Coordinates | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const coords = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
          setState({ coords, error: null, isLocating: false });
          resolve(coords);
        },
        (err) => {
          setState({
            coords: null,
            error: { kind: kindFromCode(err), message: err.message },
            isLocating: false,
          });
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
      );
    });
  }, []);

  return { ...state, locate };
}
