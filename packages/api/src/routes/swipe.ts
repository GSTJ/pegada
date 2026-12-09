import { DogProfileRequiredError } from "@pegada/shared/errors/errors";

import { DogService } from "../services/dog-service";
import { SuggestionService } from "../services/SuggestionService/suggestion-service";
import { SwipeService } from "../services/swipe-service";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { swipeInputSchema, swipeQueryInputSchema } from "./input-schemas";

export const swipeRouter = createTRPCRouter({
  all: protectedProcedure
    .input(swipeQueryInputSchema)
    .query(async ({ ctx, input }) => {
      const dog = await ctx.db.dog.findFirst({
        where: { userId: ctx.session.user.id, banned: false, deletedAt: null },
      });

      if (!dog) {
        throw new DogProfileRequiredError();
      }

      const potentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        input.limit,
        input.notIn ?? [],
      );

      return potentialMatches;
    }),
  /**
   * The free allowance as it stands now, for the deck's first paint. After
   * that the counter rides on each `swipe` response. `remainingLikes` is
   * `null` for a user with no limit.
   */
  remainingLikes: protectedProcedure.query(({ ctx }) =>
    new SwipeService({ language: ctx.language }).getLikeQuota({
      userId: ctx.session.user.id,
    }),
  ),
  swipe: protectedProcedure
    .input(swipeInputSchema)
    .mutation(async ({ ctx, input }) => {
      const dog = await DogService.getFullDogByUserId(ctx.session.user.id);

      if (!dog) {
        throw new DogProfileRequiredError();
      }

      const swipeService = new SwipeService({ language: ctx.language });
      const swipe = await swipeService.swipeDog({
        requester: dog,
        responderId: input.id,
        swipeType: input.swipeType,
        userId: ctx.session.user.id,
      });

      return swipe;
    }),
});
