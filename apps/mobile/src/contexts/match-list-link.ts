import type { AppRouter, RouterOutputs } from "@pegada/api";
import type { TRPCLink } from "@trpc/client";
import type { Unsubscribable } from "@trpc/server/observable";

import { observable } from "@trpc/server/observable";

type Session = {
  /** The last list the server sent, and its name for it. */
  held?: { fingerprint: string; matches: RouterOutputs["match"]["getAll"] };
  /** The server is older than `getAllIfChanged`, so stop asking for it. */
  isServerOlder?: boolean;
};

let session: Session = {};

/**
 * Drops the list with the account it belongs to. A poll still on its way at
 * logout writes to the session it started in, which nothing reads any more.
 */
export const forgetMatchList = () => {
  session = {};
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
export const matchListLink: TRPCLink<AppRouter> =
  () =>
  ({ op, next }) => {
    const current = session;
    if (op.path !== "match.getAll" || current.isServerOlder) return next(op);

    return observable((observer) => {
      // Two fetches can overlap, so each one answers from the list it named.
      const sent = current.held;
      let fallback: Unsubscribable | undefined;

      const request = next({
        ...op,
        path: "match.getAllIfChanged",
        input: { fingerprint: sent?.fingerprint },
      }).subscribe({
        next: ({ context, result }) => {
          const answer =
            result.data as RouterOutputs["match"]["getAllIfChanged"];
          if (answer.changed) current.held = answer;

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
          // for the rest of the session.
          current.isServerOlder = true;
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
