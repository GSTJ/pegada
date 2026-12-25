import * as Location from "expo-location";

import { getTrcpContext } from "@/contexts/trcp-context";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";

export enum UpdateLocationError {
  PermissionNotGranted = "Location permission not granted",
  PositionTimeout = "Location position timed out",
}

/**
 * expo-location has no timeout option, so this is a backstop for a native call
 * that never settles. It sits above the point where the platforms give up by
 * themselves (Android's fused provider at about 30 s), so a slow indoor fix
 * that would arrive is never cut off.
 */
export const POSITION_TIMEOUT_MS = 35_000;

/** How long the place name is worth holding the coordinates back. */
export const GEOCODE_TIMEOUT_MS = 5000;

const withTimeout = async <T>(
  promise: Promise<T>,
  ms: number,
  message: string,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const getApproximatedPosition = async () => {
  const lastKnownPosition = await Location.getLastKnownPositionAsync({
    maxAge: 1000 * 60 * 60 * 24 * 2, // 2 days
  });

  if (lastKnownPosition) return lastKnownPosition.coords;

  const currentPostion = await withTimeout(
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
    POSITION_TIMEOUT_MS,
    UpdateLocationError.PositionTimeout,
  );

  return currentPostion.coords;
};

/**
 * City / state / country are display copy — they name the coordinates on the
 * Profile row and nowhere else. The coordinates themselves are what the deck
 * is built from: `SuggestionService.getPotentialMatches` orders every card by
 * `ST_DistanceSphere` against `User.latitude/longitude`, and a user with NULL
 * coordinates sorts into the last distance bucket of everyone's stack and
 * sees `distance: null` on every card.
 *
 * So the reverse geocode is not allowed to take the write down with it. It is
 * a network round-trip to Apple/Google's geocoder, it fails offline, and it
 * has no backend at all on a bare Android emulator image — before this, one
 * throw from it discarded a location the user had just granted, with only a
 * generic "something went wrong" alert to show for it.
 *
 * A geocoder that never answers is the same case, hence the timeout. The names
 * go out as null rather than being left out of the update, which would keep the
 * old city next to the new coordinates.
 */
const reverseGeocode = async (position: {
  latitude: number;
  longitude: number;
}) => {
  try {
    const [place] = await withTimeout(
      Location.reverseGeocodeAsync(position),
      GEOCODE_TIMEOUT_MS,
      "Reverse geocode timed out",
    );

    return {
      city: place?.city ?? null,
      state: place?.region ?? null,
      country: place?.country ?? null,
    };
  } catch (error) {
    sendError(error);
    return { city: null, state: null, country: null };
  }
};

export const updateUserLocation = async (newLocation?: {
  longitude: number;
  latitude: number;
}) => {
  // Checked before the request so the event can be limited to the case where
  // the OS actually put a dialog on screen. This function also backs the manual
  // re-pick on LocationMap, which every user reaches with permission already
  // granted; tracking the request's answer alone would report a permission
  // decision every time somebody dragged the map pin.
  const existing = await Location.getForegroundPermissionsAsync();
  const willPrompt = existing.status !== "granted" && existing.canAskAgain;

  const { status } = await Location.requestForegroundPermissionsAsync();

  if (willPrompt) {
    analytics.track({
      event_type: "Location Permission",
      event_properties: { status: status === "granted" ? "granted" : "denied" },
    });
  }

  if (status !== "granted") {
    throw new Error(UpdateLocationError.PermissionNotGranted);
  }

  const position = newLocation ?? (await getApproximatedPosition());

  const location = {
    latitude: position.latitude,
    longitude: position.longitude,
    ...(await reverseGeocode(position)),
  };

  const newUserData =
    await getTrcpContext().client.user.update.mutate(location);

  getTrcpContext().myDog.get.setData(undefined, (oldDogData) => {
    if (!oldDogData) return undefined;
    return {
      ...oldDogData,
      user: {
        ...newUserData,
        ...location,
      },
    };
  });

  return newUserData;
};
