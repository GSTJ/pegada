import { z } from "zod";

import { LIKES_CURSOR_PATTERN, LikesService } from "../services/likes-service";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const likesReceivedInputSchema = z
  .object({ cursor: z.string().regex(LIKES_CURSOR_PATTERN).optional() })
  .optional();

/** `max`: stop counting there. Optional, and without it the count is exact. */
export const likesCountInputSchema = z
  .object({ max: z.number().int().min(1).max(1000).optional() })
  .optional();

export const likesRouter = createTRPCRouter({
  /**
   * The dogs that liked you and that you have not answered yet.
   *
   * What comes back depends on the plan the server has on file, never on
   * anything the client sends: `locked: true` is a count and blurred tiles with
   * no dog identity in them, `locked: false` is the full page. Liking back goes
   * through `swipe.swipe`, so matching, pushes and limits stay in one place.
   */
  received: protectedProcedure
    .input(likesReceivedInputSchema)
    .query(({ ctx, input }) =>
      LikesService.receivedForUser({
        userId: ctx.session.user.id,
        cursor: input?.cursor,
      }),
    ),

  /**
   * How many dogs are waiting, for the tab badge. A plain count with the same
   * visibility rules as `received`, so the badge can poll often without paging
   * through dogs it will never draw.
   */
  count: protectedProcedure
    .input(likesCountInputSchema)
    .query(({ ctx, input }) =>
      LikesService.countForUser({
        userId: ctx.session.user.id,
        max: input?.max,
      }),
    ),
});
