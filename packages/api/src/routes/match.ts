import { DogService } from "../services/dog-service";
import MatchService from "../services/match-service";
import { fingerprintMatchList } from "../shared/match-list-fingerprint";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import { matchListPollInputSchema } from "./input-schemas";

const getMatches = async (userId: string) => {
  const dog = await DogService.getDogByUserId(userId);
  return MatchService.getMatchesForDog(dog.id);
};

export const matchRouter = createTRPCRouter({
  getAll: protectedProcedure.query(({ ctx }) =>
    getMatches(ctx.session.user.id),
  ),
  /**
   * `getAll` for a client that may already hold the answer. The Messages tab
   * asks every few seconds and the list has almost never moved.
   *
   * Its own procedure rather than an input on `getAll`: installed builds, and
   * every reader of that cache in the app, count on `getAll` being an array.
   */
  getAllIfChanged: protectedProcedure
    .input(matchListPollInputSchema)
    .query(async ({ ctx, input }) => {
      const matches = await getMatches(ctx.session.user.id);
      const fingerprint = fingerprintMatchList(matches);

      if (input.fingerprint === fingerprint) return { changed: false as const };

      return { changed: true as const, fingerprint, matches };
    }),
});
