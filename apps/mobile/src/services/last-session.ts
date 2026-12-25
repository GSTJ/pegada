import type { SwipeDeckMeta, SwipeDog } from "@/store/reducers/dogs/swipe";

import Constants from "expo-constants";

import superjson from "superjson";

import { sendError } from "@/services/error-tracking";
import {
  getLoggedUserID,
  getUserIDFromLiveToken,
} from "@/services/get-logged-user-id";
import {
  deleteData,
  getData,
  StorageKeys,
  storeData,
} from "@/services/storage";

/**
 * What the next cold start needs to open on the deck without waiting for the
 * network: the cards nobody has swiped yet, for a user the server has already
 * sent to the swipe screen. A file existing at all is that last route decision.
 *
 * It only ever decides what the first frame shows. The launch asks the server
 * the same questions as before, and that answer wins (see
 * services/launch-route).
 */

/** Bump when `SwipeDog` or the shape below changes without an app version. */
const SCHEMA_VERSION = 1;

/**
 * Counted from the last deck the server sent. Long enough for someone who opens
 * the app every few days, short enough that the cards are still mostly right.
 */
export const LAST_SESSION_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export type LastDeck = { dogs: SwipeDog[]; meta?: SwipeDeckMeta };

type StoredSession = LastDeck & {
  appVersion: string;
  fetchedAt: number;
  schemaVersion: number;
  userId: string;
};

const getAppVersion = () => Constants.expoConfig?.version ?? "0.0.0";

/** Whose deck may be written. Unset until the server, or the file, says so. */
let owner: string | undefined;
let fetchedAt = 0;

/**
 * One at a time and in the order they were asked for, so a card that was just
 * swiped cannot be written back by a slower, older write, and nothing lands
 * after the logout that was meant to remove it.
 */
let queue: Promise<unknown> = Promise.resolve();

const enqueue = <T>(run: () => Promise<T>): Promise<T | undefined> => {
  const result = queue.then(run).catch((error) => {
    sendError(error);
    return undefined;
  });
  queue = result;
  return result;
};

const forget = async () => {
  owner = undefined;
  await deleteData(StorageKeys.LastSession);
};

/** Logout, or the server sending this user anywhere but the swipe screen. */
export const forgetLastSession = () => enqueue(forget);

/** The server just sent this user to the swipe screen. */
export const confirmLastSession = () =>
  enqueue(async () => {
    owner = await getLoggedUserID();
  });

/**
 * Written on every swipe and not debounced: the file has to be right if the app
 * is killed straight after one.
 */
export const saveLastDeck = (
  { dogs, meta }: LastDeck,
  { isFresh }: { isFresh: boolean },
) => {
  const now = Date.now();

  return enqueue(async () => {
    if (isFresh) fetchedAt = now;
    if (!owner) return;

    if (dogs.length === 0) {
      await deleteData(StorageKeys.LastSession);
      return;
    }

    const session: StoredSession = {
      appVersion: getAppVersion(),
      dogs,
      fetchedAt,
      meta,
      schemaVersion: SCHEMA_VERSION,
      userId: owner,
    };
    await storeData(StorageKeys.LastSession, superjson.stringify(session));
  });
};

const isUsable = (session: Partial<StoredSession> | null, userId?: string) => {
  const age = Date.now() - (session?.fetchedAt ?? 0);

  return (
    session?.schemaVersion === SCHEMA_VERSION &&
    session.appVersion === getAppVersion() &&
    Boolean(userId) &&
    session.userId === userId &&
    // A clock moved backwards makes the age negative, which proves nothing.
    age >= 0 &&
    age < LAST_SESSION_MAX_AGE_MS &&
    Array.isArray(session.dogs) &&
    session.dogs.length > 0 &&
    session.dogs.every((dog) => dog?.id && Array.isArray(dog.images))
  );
};

/** The last session's deck, or null when this launch has to ask first. */
export const readLastDeck = () =>
  enqueue(async (): Promise<LastDeck | null> => {
    const stored = await getData(StorageKeys.LastSession);
    if (!stored) return null;

    try {
      const session = superjson.parse<StoredSession>(stored);
      const userId = await getUserIDFromLiveToken();

      if (isUsable(session, userId)) {
        owner = userId;
        ({ fetchedAt } = session);
        return { dogs: session.dogs, meta: session.meta };
      }
    } catch (error) {
      sendError(error);
    }

    await forget();
    return null;
  });
