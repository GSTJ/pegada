import { DogProfileRequiredError } from "@pegada/shared/errors/errors";

import { DogService } from "../services/dog-service";
import { SuggestionService } from "../services/SuggestionService/suggestion-service";
import { SwipeService } from "../services/swipe-service";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  swipeInputSchema,
  swipeQueryInputSchema,
  swipeUndoInputSchema,
} from "./input-schemas";

export const swipeRouter = createTRPCRouter({
  /**
   * The deck as a bare list. Kept as it was for the app versions already
   * installed, which read the response as an array; `deck` is the same page
   * with a description of it.
   */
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
   * One page of the deck plus what the app needs to describe it honestly: the
   * radius in force, how far the page reached, and, when it came back short,
   * why. See `DeckMeta`.
   */
  deck: protectedProcedure
    .input(swipeQueryInputSchema)
    .query(async ({ ctx, input }) => {
      const dog = await ctx.db.dog.findFirst({
        where: { userId: ctx.session.user.id, banned: false, deletedAt: null },
      });

      if (!dog) {
        throw new DogProfileRequiredError();
      }

      return SuggestionService.getDeck(dog, input.limit, input.notIn ?? []);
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
  /**
   * Premium rewind: takes back the caller's latest swipe on `id`, refunds the
   * like and removes it from the other dog's Likes You. Answers
   * `{ undone, remainingLikes, likeLimit }`; `undone` is false when there is
   * nothing left to undo (a repeat call), and a swipe that cannot be undone is
   * refused with `SWIPE_UNDO_NOT_ALLOWED` and a reason.
   */
  undo: protectedProcedure
    .input(swipeUndoInputSchema)
    .mutation(({ ctx, input }) =>
      new SwipeService({ language: ctx.language }).undoSwipe({
        responderId: input.id,
        userId: ctx.session.user.id,
      }),
    ),
});
