import type { SwipeDeckMeta, SwipeDog } from "@/store/reducers/dogs/swipe";

import Constants from "expo-constants";

import superjson from "superjson";

import { sendError } from "@/services/error-tracking";
import { getLoggedUserID } from "@/services/get-logged-user-id";
import {
  deleteData,
  getData,
  StorageKeys,
  storeData,
} from "@/services/storage";

/**
 * The cards nobody has swiped yet, kept so the next cold start can open on them
 * without waiting for the network (see services/launch-route). The file exists
 * only while its user belongs on the swipe screen.
 */

/** Bump when the shape below changes without a new app version. */
const SCHEMA_VERSION = 1;

/** Counted from the last deck the server sent, not from the last swipe. */
const LAST_SESSION_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

type LastDeck = { dogs: SwipeDog[]; meta?: SwipeDeckMeta };

type StoredSession = LastDeck & {
  fetchedAt: number;
  userId: string;
  version: string;
};

const getVersion = () => `${SCHEMA_VERSION}/${Constants.expoConfig?.version}`;

/** Whose deck may be written. Nobody's until the swipe screen starts one. */
let owner: string | undefined;
let fetchedAt = 0;

/**
 * One at a time and in the order they were asked for, so an older write cannot
 * bring a swiped card back, and nothing lands after the logout that removed it.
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

/** A logout, or this user belonging anywhere but the swipe screen. */
export const forgetLastSession = () => enqueue(forget);

/** Not debounced: the file has to be right if the app is killed after a swipe. */
export const saveLastDeck = (
  { dogs, meta }: LastDeck,
  { isFresh = false, isStart = false },
) => {
  const now = Date.now();

  return enqueue(async () => {
    if (isStart) owner = await getLoggedUserID();
    if (isFresh) fetchedAt = now;
    if (!owner) return;

    if (dogs.length === 0) {
      await deleteData(StorageKeys.LastSession);
      return;
    }

    const session: StoredSession = {
      dogs,
      fetchedAt,
      meta,
      userId: owner,
      version: getVersion(),
    };
    await storeData(StorageKeys.LastSession, superjson.stringify(session));
  });
};

/** The last session's deck, or null when this launch has to ask first. */
export const readLastDeck = () =>
  enqueue(async (): Promise<LastDeck | null> => {
    const stored = await getData(StorageKeys.LastSession);
    if (!stored) return null;

    try {
      const session = superjson.parse<StoredSession>(stored);
      const age = Date.now() - session.fetchedAt;

      if (
        session.version === getVersion() &&
        // A clock moved backwards makes the age negative, which proves nothing.
        age >= 0 &&
        age < LAST_SESSION_MAX_AGE_MS &&
        session.userId === (await getLoggedUserID({ mustBeLive: true }))
      ) {
        ({ fetchedAt } = session);
        return { dogs: session.dogs, meta: session.meta };
      }
    } catch (error) {
      sendError(error);
    }

    await forget();
    return null;
  });
