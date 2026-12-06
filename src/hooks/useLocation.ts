import { useState, useEffect, useCallback } from 'react';
import * as Location from 'expo-location';
import { DEFAULT_LOCATION } from '@utils/geo';

/**
 * 位置を待つ上限。端末によっては getCurrentPositionAsync が返ってこず、
 * 地図のカードも＋も出ないままになっていた（1.4.0 で上限を付けた）
 */
export const LOCATION_TIMEOUT_MS = 8000;

/** 上限を過ぎたときに使う、最後に分かっていた位置の古さの上限。古い位置を「今いる所」にしない */
export const LAST_KNOWN_MAX_AGE_MS = 60 * 60 * 1000;

/** 最後に分かっていた位置を待つ上限 */
export const LAST_KNOWN_TIMEOUT_MS = 1000;

const TIMEOUT_MESSAGE = 'Location timed out';

interface LocationCoords {
  latitude: number;
  longitude: number;
}

export interface LocationState {
  location: LocationCoords | null;
  isLoading: boolean;
  error: string | null;
  permissionStatus: Location.PermissionStatus | null;
  refreshLocation: () => Promise<LocationCoords | null>;
}

export function useLocation(): LocationState {
  const [location, setLocation] = useState<LocationCoords | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<Location.PermissionStatus | null>(null);

  const fetchLocation = useCallback(async (): Promise<LocationCoords | null> => {
    try {
      const { status } = await Location.getForegroundPermissionsAsync();
      setPermissionStatus(status);

      if (status !== Location.PermissionStatus.GRANTED) {
        setLocation(DEFAULT_LOCATION);
        setIsLoading(false);
        return null;
      }

      const position = await currentPositionWithin(LOCATION_TIMEOUT_MS);
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      setLocation(coords);
      setError(null);
      return coords;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      setError(message);
      setLocation(DEFAULT_LOCATION);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLocation();
  }, [fetchLocation]);

  const refreshLocation = useCallback(async (): Promise<LocationCoords | null> => {
    setIsLoading(true);
    setError(null);
    return fetchLocation();
  }, [fetchLocation]);

  return {
    location,
    isLoading,
    error,
    permissionStatus,
    refreshLocation,
  };
}

/** ms までに返らなければ null。後から失敗しても race が受け止めるので未処理の reject にならない */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** 上限までに取れなければ、最後に分かっていた位置。それも無ければ投げる */
async function currentPositionWithin(ms: number): Promise<Location.LocationObject> {
  const position = await within(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
    ms
  );
  if (position) return position;
  // 最後の位置を読む所でも固まることがあるので、短い上限を付ける
  const lastKnown = await within(
    Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }),
    LAST_KNOWN_TIMEOUT_MS
  ).catch(() => null);
  if (lastKnown) return lastKnown;
  throw new Error(TIMEOUT_MESSAGE);
}
