import { useState, useEffect, useCallback } from 'react';
import * as Location from 'expo-location';
import { DEFAULT_LOCATION } from '@utils/geo';

/**
 * 位置を待つ上限。端末によっては getCurrentPositionAsync が返ってこず、
 * 地図のカードも＋も出ないままになっていた（1.4.0 で上限を付けた）
 */
export const LOCATION_TIMEOUT_MS = 8000;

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

/** 上限までに取れなければ、最後に分かっていた位置。それも無ければ投げる */
async function currentPositionWithin(ms: number): Promise<Location.LocationObject> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      timeout,
    ]);
    if (position) return position;
  } finally {
    clearTimeout(timer);
  }
  const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
  if (lastKnown) return lastKnown;
  throw new Error(TIMEOUT_MESSAGE);
}
