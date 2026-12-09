import { z } from "zod";

import { LIKES_CURSOR_PATTERN, LikesService } from "../services/likes-service";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const likesReceivedInputSchema = z
  .object({ cursor: z.string().regex(LIKES_CURSOR_PATTERN).optional() })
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
});
