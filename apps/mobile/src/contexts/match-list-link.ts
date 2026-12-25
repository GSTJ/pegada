import type { AppRouter, RouterOutputs } from "@pegada/api";
import type { TRPCLink } from "@trpc/client";
import type { Unsubscribable } from "@trpc/server/observable";

import { observable } from "@trpc/server/observable";

type HeldList = {
  fingerprint: string;
  matches: RouterOutputs["match"]["getAll"];
};

/**
 * Answers `match.getAll` without downloading a list the app already holds.
 *
 * The Messages tab asks for the whole list every few seconds and it is almost
 * always the same one. This sends the fingerprint of the last list the server
 * gave us, and a server that would send that list again says so instead.
 *
 * It lives under React Query, not in the screen, so that a fetch still ends
 * with exactly what the server has now. Everything built on the `match.getAll`
 * cache (invalidate, setData, the other screens) works as if it had been
 * downloaded. Two things hold that up:
 *
 * - The fingerprint is kept with the list it came with, never with the cached
 *   one, which other code patches when a message is sent or a dog unmatched.
 * - "Unchanged" hands back that same object. New `Date`s would look like new
 *   data to React Query and re-render every row.
 */
export const matchListLink: TRPCLink<AppRouter> = () => {
  // Outliving a logout is harmless: the server only calls it unchanged for the
  // next account if that account's list is identical.
  let held: HeldList | undefined;
  let isSupported = true;

  return ({ op, next }) => {
    if (op.path !== "match.getAll" || !isSupported) return next(op);

    return observable((observer) => {
      // Two fetches can overlap, so each one answers from the list it named.
      const sent = held;
      let fallback: Unsubscribable | undefined;

      const request = next({
        ...op,
        path: "match.getAllIfChanged",
        input: { fingerprint: sent?.fingerprint },
      }).subscribe({
        next: ({ context, result }) => {
          const answer =
            result.data as RouterOutputs["match"]["getAllIfChanged"];
          if (answer.changed) held = answer;

          const data = answer.changed ? answer.matches : sent?.matches;
          observer.next({ context, result: { type: "data", data } });
        },
        error: (error) => {
          const { data } = error;
          if (!data || !("code" in data) || data.code !== "NOT_FOUND") {
            observer.error(error);
            return;
          }

          // A server from before this procedure existed: an update can reach
          // the phone first, and a release can be rolled back. Ask the old way
          // until the next launch.
          isSupported = false;
          fallback = next(op).subscribe(observer);
        },
        complete: () => observer.complete(),
      });

      return () => {
        request.unsubscribe();
        fallback?.unsubscribe();
      };
    });
  };
};
