import { createHash } from "node:crypto";

/**
 * A short name for the exact content of a match list, so a client can ask
 * "still this one?" instead of downloading it again.
 *
 * It hashes the finished answer rather than a list of things that can change
 * it (a message, a photo, a ban, a moved owner), so nothing can be forgotten:
 * a different answer is a different fingerprint. It holds no state and no
 * secret, so every server instance names the same list the same way.
 *
 * Hashed in id order because the list comes sorted by message count alone, and
 * the database may return the ties in a different order each time. Position
 * says nothing by itself: the app sorts by last message, which is hashed.
 */
export const fingerprintMatchList = (matches: { id: string }[]) => {
  // Compared as plain strings: a locale could order ids differently per host.
  const inIdOrder = [...matches].sort((a, b) => (a.id < b.id ? -1 : 1));

  return createHash("sha256")
    .update(JSON.stringify(inIdOrder))
    .digest("base64url");
};
