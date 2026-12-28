import { faker } from "@faker-js/faker";
import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import { ANALYTICS_EVENTS } from "@pegada/shared/analytics/events";
import { IMAGE_STATUS } from "@pegada/shared/schemas/dog-schema";
import {
  Color,
  Dog,
  Gender,
  PlanType,
  Prisma,
  Size,
  SwipeType,
} from "@prisma/client";
import { z } from "zod";

import { dogSafeSchema } from "../../dtos/dog-dto";
import { observability } from "../../shared/observability";
import { SwipeService } from "../swipe-service";
import {
  getRadiusSteps,
  getShortReason,
  SuggestionService,
} from "./suggestion-service";

jest.mock("../../shared/observability", () => ({
  observability: {
    enabled: false,
    disabledReason: "explicitly-disabled",
    capture: jest.fn(),
    captureError: jest.fn(),
    identify: jest.fn(),
    reset: jest.fn(),
    register: jest.fn(),
    flush: jest.fn(),
    shutdown: jest.fn(),
  },
  getPostHogNode: jest.fn(() => null),
}));

afterAll(async () => {
  await prisma.$disconnect();
});

// Pulled out of the fixture literals below: nesting a faker call inside an
// options object inside a fixture inside `Promise.all` reads worse than a name.
const randomColor = () => faker.helpers.arrayElement(Object.values(Color));
const randomSize = () => faker.helpers.arrayElement(Object.values(Size));
const smallInt = () => faker.number.int({ min: 1, max: 10 });

const LIMIT = 10;

const capture = observability.capture as unknown as jest.Mock;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000);

/**
 * Backdates a pass. `updatedAt` is `@updatedAt`, so writing it through the
 * client would just stamp it with now again.
 */
const backdatePass = (requesterId: string, responderId: string, at: Date) =>
  prisma.$executeRaw`UPDATE "Interest" SET "updatedAt" = ${at} WHERE "requesterId" = ${requesterId} AND "responderId" = ${responderId}`;

/** The last Deck Served event, minus the distinct id every capture carries. */
const lastDeckServed = () => {
  const call = [...capture.mock.calls]
    .reverse()
    .find(([event]) => event === ANALYTICS_EVENTS.DECK_SERVED);

  if (!call) return null;

  const { distinctId: _distinctId, ...properties } = call[1] as Record<
    string,
    unknown
  >;

  return properties;
};

/** The first query of a deck, as it was sent. */
const primaryQuery = async (dog: Dog, limit: number) => {
  const queries = jest.spyOn(prisma, "$queryRaw");
  await SuggestionService.getDeck(dog, limit, []);
  const [strings, ...values] = queries.mock.calls[0] as unknown as [
    TemplateStringsArray,
    ...unknown[],
  ];
  queries.mockRestore();

  return Prisma.sql(strings, ...values);
};

type PlanNode = {
  "Actual Loops": number;
  "Actual Rows": number;
  Plans?: PlanNode[];
  "Relation Name"?: string;
};

/** Runs a query under EXPLAIN and adds up the photos its plan had to read. */
const countImageRowsRead = async (query: Prisma.Sql) => {
  const [row] = await prisma.$queryRawUnsafe<
    { "QUERY PLAN": { Plan: PlanNode }[] }[]
  >(`EXPLAIN (ANALYZE, FORMAT JSON) ${query.text}`, ...query.values);

  const count = (node: PlanNode): number =>
    (node["Relation Name"] === "Image"
      ? node["Actual Rows"] * node["Actual Loops"]
      : 0) +
    (node.Plans ?? []).reduce((total, child) => total + count(child), 0);

  return count(row!["QUERY PLAN"][0]!.Plan);
};

beforeAll(async () => {
  // Seed the database
  await prisma.breed.deleteMany();
  await prisma.breed.createMany({ data: breedData });
});

beforeEach(async () => {
  capture.mockClear();
  await prisma.image.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.image.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
});

describe("SuggestionService", () => {
  describe("getPotentialMatches", () => {
    it("returns the right dog schema with the dog's distance", async () => {
      const [{ dog }] = await Promise.all([
        generateFakeUserWithDog(
          {
            gender: Gender.MALE,
          },
          {
            latitude: 1,
            longitude: 1,
          },
        ),
        generateFakeUserWithDog(
          {
            gender: Gender.FEMALE,
            breed: {},
          },
          {
            latitude: undefined,
            longitude: undefined,
          },
        ),
        generateFakeUserWithDog(
          {
            gender: Gender.FEMALE,
            color: randomColor(),
            size: randomSize(),
            preferredColor: randomColor(),
            preferredMaxAge: smallInt(),
            preferredMaxDistance: smallInt(),
            preferredMinAge: smallInt(),
            preferredSize: randomSize(),
            bio: faker.lorem.paragraph(),
            birthDate: new Date().toISOString(),
            name: faker.person.firstName(),
            weight: smallInt(),
          },
          {
            latitude: 0.05,
            longitude: 0.05,
          },
        ),
      ]);

      const potentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      z.array(dogSafeSchema).parse(potentialMatches);

      // Check if the breed is included correctly
      expect(
        potentialMatches.some((potentialMatch) => potentialMatch.breed?.id),
      ).toBeTruthy();

      // Check if the distance is included correctly
      expect(
        potentialMatches.some((potentialMatch) => potentialMatch.distance),
      ).toBeTruthy();

      // Check if distance is omitted when latitude or longitude is not provided
      expect(
        potentialMatches.some((potentialMatch) => !potentialMatch.distance),
      ).toBeTruthy();
    });

    it("returns the right amount of potential matches", async () => {
      const { dog } = await generateFakeUserWithDog({
        gender: Gender.MALE,
      });

      const emptyPotentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      expect(emptyPotentialMatches).toHaveLength(0);

      const EXTRA_DOGS = 2;

      await Promise.all(
        Array.from({ length: LIMIT + EXTRA_DOGS }).map(() =>
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
          }),
        ),
      );

      const fullPotentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      expect(fullPotentialMatches).toHaveLength(10);
    });

    it("excludes every dog the client already loaded", async () => {
      const [{ dog }, { dog: excludedDog }, { dog: includedDog }] =
        await Promise.all([
          generateFakeUserWithDog({ gender: Gender.MALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
        ]);

      const potentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [excludedDog.id],
      );

      expect(potentialMatches.map(({ id }) => id)).toContain(includedDog.id);
      expect(potentialMatches.map(({ id }) => id)).not.toContain(
        excludedDog.id,
      );
    });

    it("throws an error if dog user ID is not provided", async () => {
      const dog = {} as Dog;

      await expect(
        SuggestionService.getPotentialMatches(dog, LIMIT, []),
      ).rejects.toThrow("User ID is required");
    });

    it("returns dogs ordered by distance", async () => {
      const [
        { dog },
        { dog: farDog },
        { dog: withoutLocation },
        { dog: nearDog },
      ] = await Promise.all([
        generateFakeUserWithDog(
          { gender: Gender.MALE },
          { latitude: 0, longitude: 0 },
        ),
        generateFakeUserWithDog(
          { gender: Gender.FEMALE },
          { latitude: 10, longitude: 10 },
        ),
        generateFakeUserWithDog(
          { gender: Gender.FEMALE },
          { latitude: undefined, longitude: undefined },
        ),
        generateFakeUserWithDog(
          { gender: Gender.FEMALE },
          { latitude: 1, longitude: 1 },
        ),
      ]);

      const potentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      expect(potentialMatches).toHaveLength(3);
      expect(potentialMatches[0]!.id).toEqual(nearDog.id);
      expect(potentialMatches[1]!.id).toEqual(farDog.id);
      expect(potentialMatches[2]!.id).toEqual(withoutLocation.id);
    });

    test("swiped dogs are not returned", async () => {
      const { dog } = await generateFakeUserWithDog({
        gender: Gender.MALE,
      });
      const { dog: swipedDog } = await generateFakeUserWithDog({
        gender: Gender.FEMALE,
      });

      const firstPotentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      expect(firstPotentialMatches[0]?.id).toEqual(swipedDog.id);

      // Simulate a swipe
      await SwipeService.createOrUpdateInterest(
        dog.id,
        swipedDog.id,
        SwipeType.INTERESTED,
      );

      const secondPotentialMatches =
        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

      expect(secondPotentialMatches[0]?.id).not.toEqual(swipedDog.id);
    });

    test("premium users have priority on the queue if they liked you", async () => {
      const [{ dog }, { dog: nonPremiumDog }, { dog: premiumDog }] =
        await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { longitude: 0, latitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { plan: PlanType.FREE, longitude: 0, latitude: 0 }, // Free is closer
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { plan: PlanType.PREMIUM, longitude: 1, latitude: 1 }, // But premium should have priority
          ),
        ]);

      const beforeLikesPotentialMatches =
        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

      // Check that the first potential match is the free user
      expect(beforeLikesPotentialMatches[0]!.id).toEqual(nonPremiumDog.id);

      // Simulate them both liking you
      await Promise.all([
        SwipeService.createOrUpdateInterest(
          premiumDog.id,
          dog.id,
          SwipeType.INTERESTED,
        ),
        SwipeService.createOrUpdateInterest(
          nonPremiumDog.id,
          dog.id,
          SwipeType.INTERESTED,
        ),
      ]);

      const afterLikesPotentialMatches =
        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

      // Check that the first potential match is the premium user
      expect(afterLikesPotentialMatches[0]!.id).toEqual(premiumDog.id);
    });

    test("a premium dog that liked someone else does not jump the queue", async () => {
      const [
        { dog },
        { dog: nearDog },
        { dog: premiumStranger },
        { dog: bystander },
      ] = await Promise.all([
        generateFakeUserWithDog(
          { gender: Gender.MALE },
          { longitude: 0, latitude: 0 },
        ),
        generateFakeUserWithDog(
          { gender: Gender.FEMALE },
          { plan: PlanType.FREE, longitude: 0, latitude: 0 }, // Co-located
        ),
        generateFakeUserWithDog(
          { gender: Gender.FEMALE },
          { plan: PlanType.PREMIUM, longitude: 1, latitude: 1 }, // Further away
        ),
        // Not in `dog`'s deck at all — same gender as the swiper.
        generateFakeUserWithDog(
          { gender: Gender.MALE },
          { longitude: 5, latitude: 5 },
        ),
      ]);

      // The premium dog liked SOMEONE ELSE. Being premium buys priority over
      // the people who liked you, not over everyone's deck everywhere.
      await SwipeService.createOrUpdateInterest(
        premiumStranger.id,
        bystander.id,
        SwipeType.INTERESTED,
      );

      const potentialMatches = await SuggestionService.getPotentialMatches(
        dog,
        LIMIT,
        [],
      );

      expect(potentialMatches[0]!.id).toEqual(nearDog.id);
    });

    describe("Preferences", () => {
      test("gender", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
          generateFakeUserWithDog({ gender: Gender.MALE }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        const primary = potentialMatches.filter(
          (match) => match.deckTier === "primary",
        );

        expect(primary).toHaveLength(1);
        expect(primary[0]?.gender).toEqual(Gender.MALE);

        // The same gender dog is only ever a refill, never part of the deck
        // the preference describes.
        expect(potentialMatches[1]?.gender).toEqual(Gender.FEMALE);
        expect(potentialMatches[1]?.deckTier).toEqual("same_gender");
      });

      test("size", async () => {
        const numberOfMediumDogs = 2;

        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: Gender.MALE,
            size: Size.SMALL,
            preferredSize: Size.MEDIUM,
          }),
          generateFakeUserWithDog({ gender: Gender.FEMALE, size: Size.GIANT }),
          ...Array.from({ length: numberOfMediumDogs }).map(() =>
            generateFakeUserWithDog({
              gender: Gender.FEMALE,
              size: Size.MEDIUM,
            }),
          ),
          generateFakeUserWithDog({ gender: Gender.FEMALE, size: Size.SMALL }),
          generateFakeUserWithDog({ gender: Gender.FEMALE, size: Size.LARGE }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(numberOfMediumDogs);
      });

      test("color", async () => {
        const numberOfGoldenDogs = 2;

        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: Gender.MALE,
            color: Color.BROWN,
            preferredColor: Color.GOLDEN,
          }),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            color: Color.BLACK,
          }),
          ...Array.from({ length: numberOfGoldenDogs }).map(() =>
            generateFakeUserWithDog({
              gender: Gender.FEMALE,
              color: Color.GOLDEN,
            }),
          ),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            color: Color.WHITE,
          }),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            color: Color.TRICOLOR,
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(numberOfGoldenDogs);
        expect(
          potentialMatches.every((match) => match?.color === Color.GOLDEN),
        ).toBe(true);
      });

      test("age", async () => {
        const preferredMinAge = 2;
        const preferredMaxAge = 4;

        const getBirthDateByAge = (age: number) =>
          new Date(
            new Date().setFullYear(new Date().getFullYear() - age),
          ).toISOString();

        const [{ dog }, { dog: preferredAgeDog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: Gender.MALE,
            preferredMinAge,
            preferredMaxAge,
          }),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            birthDate: getBirthDateByAge(preferredMinAge),
          }),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            birthDate: getBirthDateByAge(preferredMaxAge + 1),
          }),
          generateFakeUserWithDog({
            gender: Gender.FEMALE,
            birthDate: getBirthDateByAge(preferredMinAge - 1),
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(1);
        expect(potentialMatches[0]!.id).toEqual(preferredAgeDog.id);
      });

      test("distance", async () => {
        const preferredMaxDistance = 10; // in kilometers

        const [{ dog }, { dog: nearDog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE, preferredMaxDistance },
            { latitude: 0, longitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 }, // approximately 7 km away
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.2, longitude: 0.2 }, // approximately 28 km away
          ),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        const primary = potentialMatches.filter(
          (match) => match.deckTier === "primary",
        );

        expect(primary).toHaveLength(1);
        expect(primary[0]!.id).toEqual(nearDog.id);
      });
      test("breed", async () => {
        const preferredBreedId = faker.helpers.arrayElement(breedData).id!;
        const nonPreferredBreedId = faker.helpers.arrayElement(
          breedData.filter((breed) => breed.id !== preferredBreedId),
        ).id!;

        const [{ dog }, { dog: sameBreedDog }] = await Promise.all([
          generateFakeUserWithDog({ gender: "MALE" }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            breed: { connect: { id: preferredBreedId } },
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            breed: { connect: { id: nonPreferredBreedId } },
          }),
        ]);

        // Get potential matches
        const firstPotentialMatches =
          await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        expect(firstPotentialMatches).toHaveLength(2);

        // Update the dog's preferred breed
        const updatedDog = await prisma.dog.update({
          where: { id: dog.id },
          data: { preferredBreedId },
        });

        // Get potential matches
        const secondPotentialMatches =
          await SuggestionService.getPotentialMatches(updatedDog, LIMIT, []);

        expect(secondPotentialMatches).toHaveLength(1);
        expect(secondPotentialMatches[0]!.id).toEqual(sameBreedDog.id);
      });
    });

    describe("Shadowban", () => {
      it("does not return dogs with rejected images", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: "MALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            images: {
              create: {
                position: 0,
                status: IMAGE_STATUS.REJECTED,
                url: faker.image.urlLoremFlickr(),
              },
            },
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(1);
      });

      it("does not return dogs with no approved images", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: "MALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            images: {
              create: {
                position: 0,
                status: IMAGE_STATUS.PENDING,
                url: faker.image.urlLoremFlickr(),
              },
            },
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(1);
      });

      it("does not return dogs with no images", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: "MALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            images: {
              create: undefined,
            },
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(1);
      });

      it("does not return pending images", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog({
            gender: "MALE",
          }),
          generateFakeUserWithDog({
            gender: "FEMALE",
            images: {
              create: undefined,
              createMany: {
                data: [
                  {
                    position: 0,
                    status: IMAGE_STATUS.PENDING,
                    url: faker.image.urlLoremFlickr(),
                  },
                  {
                    position: 1,
                    status: IMAGE_STATUS.APPROVED,
                    url: faker.image.urlLoremFlickr(),
                  },
                ],
              },
            },
          }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(1);
        expect(potentialMatches[0]!.images).toHaveLength(1);
      });
    });

    describe("Refill", () => {
      test("a full primary deck is never topped up", async () => {
        const { dog } = await generateFakeUserWithDog({ gender: Gender.MALE });

        await Promise.all([
          ...Array.from({ length: LIMIT }).map(() =>
            generateFakeUserWithDog({ gender: Gender.FEMALE }),
          ),
          ...Array.from({ length: 3 }).map(() =>
            generateFakeUserWithDog({ gender: Gender.MALE }),
          ),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(LIMIT);
        expect(
          potentialMatches.every((match) => match.deckTier === "primary"),
        ).toBe(true);
      });

      test("a short primary deck is filled with same gender dogs, last", async () => {
        const [{ dog }, { dog: oppositeDog }] = await Promise.all([
          generateFakeUserWithDog({ gender: Gender.MALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
          generateFakeUserWithDog({ gender: Gender.MALE }),
          generateFakeUserWithDog({ gender: Gender.MALE }),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(3);
        expect(potentialMatches[0]!.id).toEqual(oppositeDog.id);
        expect(potentialMatches.map((match) => match.deckTier)).toEqual([
          "primary",
          "same_gender",
          "same_gender",
        ]);
      });

      test("dogs beyond the radius come after the ones inside it", async () => {
        const [{ dog }, { dog: nearDog }, { dog: farDog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE, preferredMaxDistance: 10 },
            { latitude: 0, longitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 }, // roughly 8 km away
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.2, longitude: 0.2 }, // roughly 31 km away
          ),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches.map((match) => match.id)).toEqual([
          nearDog.id,
          farDog.id,
        ]);
        expect(potentialMatches.map((match) => match.deckTier)).toEqual([
          "primary",
          "beyond_radius",
        ]);
        expect(potentialMatches[1]!.distance).toBeGreaterThan(10);
      });

      test("no dog is served twice across the tiers", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE, preferredMaxDistance: 10 },
            { latitude: 0, longitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.2, longitude: 0.2 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { latitude: 0.05, longitude: 0.05 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { latitude: 0.2, longitude: 0.2 },
          ),
        ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        const ids = potentialMatches.map((match) => match.id);

        // The male dog outside the radius is the one nothing reaches: the
        // radius is only dropped for the opposite gender tier.
        expect(ids).toHaveLength(3);
        expect(new Set(ids).size).toEqual(ids.length);
        expect(potentialMatches.map((match) => match.deckTier)).toEqual([
          "primary",
          "beyond_radius",
          "same_gender",
        ]);
      });

      test("a recent pass stays out of the deck", async () => {
        const [{ dog }, { dog: passedDog }] = await Promise.all([
          generateFakeUserWithDog({ gender: Gender.MALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
        ]);

        await SwipeService.createOrUpdateInterest(
          dog.id,
          passedDog.id,
          SwipeType.NOT_INTERESTED,
        );
        await backdatePass(dog.id, passedDog.id, daysAgo(13));

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(0);
      });

      test("an old pass comes back, tagged and at the end", async () => {
        const [{ dog }, { dog: passedDog }, { dog: freshDog }] =
          await Promise.all([
            generateFakeUserWithDog(
              { gender: Gender.MALE },
              { latitude: 0, longitude: 0 },
            ),
            generateFakeUserWithDog(
              { gender: Gender.FEMALE },
              { latitude: 0, longitude: 0 }, // co-located, so distance cannot be why it is last
            ),
            generateFakeUserWithDog(
              { gender: Gender.FEMALE },
              { latitude: 5, longitude: 5 },
            ),
          ]);

        await SwipeService.createOrUpdateInterest(
          dog.id,
          passedDog.id,
          SwipeType.NOT_INTERESTED,
        );
        await backdatePass(dog.id, passedDog.id, daysAgo(15));

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches.map((match) => match.id)).toEqual([
          freshDog.id,
          passedDog.id,
        ]);
        expect(potentialMatches[1]!.deckTier).toEqual("recycled_pass");
      });

      test("a like is never recycled", async () => {
        const [{ dog }, { dog: likedDog }] = await Promise.all([
          generateFakeUserWithDog({ gender: Gender.MALE }),
          generateFakeUserWithDog({ gender: Gender.FEMALE }),
        ]);

        await SwipeService.createOrUpdateInterest(
          dog.id,
          likedDog.id,
          SwipeType.INTERESTED,
        );
        await backdatePass(dog.id, likedDog.id, daysAgo(400));

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches).toHaveLength(0);
      });

      test("an active owner outranks a dormant one at the same distance", async () => {
        const [{ dog }, { dog: dormantDog }, { dog: activeDog }] =
          await Promise.all([
            generateFakeUserWithDog(
              { gender: Gender.MALE },
              { latitude: 0, longitude: 0 },
            ),
            generateFakeUserWithDog(
              { gender: Gender.FEMALE },
              { latitude: 0, longitude: 0, lastActiveAt: daysAgo(90) },
            ),
            generateFakeUserWithDog(
              { gender: Gender.FEMALE },
              { latitude: 0, longitude: 0, lastActiveAt: daysAgo(1) },
            ),
          ]);

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches.map((match) => match.id)).toEqual([
          activeDog.id,
          dormantDog.id,
        ]);
      });
    });

    describe("Page order", () => {
      test("dogs that tie on everything come out by id", async () => {
        const { dog } = await generateFakeUserWithDog(
          { gender: Gender.MALE },
          { latitude: 0, longitude: 0 },
        );
        // Created last to first, so neither age nor position in the table
        // happens to match.
        for (const id of ["tie-c", "tie-b", "tie-a"]) {
          // oxlint-disable-next-line no-await-in-loop -- The order they are written in is the point.
          await generateFakeUserWithDog(
            { gender: Gender.FEMALE, id },
            { latitude: 0, longitude: 0, lastActiveAt: null },
          );
        }

        const potentialMatches = await SuggestionService.getPotentialMatches(
          dog,
          LIMIT,
          [],
        );

        expect(potentialMatches.map(({ id }) => id)).toEqual([
          "tie-a",
          "tie-b",
          "tie-c",
        ]);
      });

      test("looks at the photos of the nearest dogs until the page is full, not of every dog", async () => {
        const at = (latitude: number) => ({ latitude, longitude: 0 });
        const { dog } = await generateFakeUserWithDog(
          { gender: Gender.MALE },
          at(0),
        );
        const hidden = await Promise.all(
          [0, 0].map((latitude) =>
            generateFakeUserWithDog({ gender: Gender.FEMALE }, at(latitude)),
          ),
        );
        await prisma.image.updateMany({
          where: { dogId: { in: hidden.map((entry) => entry.dog.id) } },
          data: { status: IMAGE_STATUS.REJECTED },
        });
        // One dog per distance bucket or farther, so the order is never a tie.
        const [first, second] = await Promise.all(
          [0.1, 0.2, 1, 2, 4, 8, 16, 32].map((latitude) =>
            generateFakeUserWithDog({ gender: Gender.FEMALE }, at(latitude)),
          ),
        );

        const { items } = await SuggestionService.getDeck(dog, 2, []);

        expect(items.map(({ id }) => id)).toEqual([
          first!.dog.id,
          second!.dog.id,
        ]);
        // The two rejected dogs on the way, the two served, and the two served
        // again for their photos. The other six are never looked at.
        expect(await countImageRowsRead(await primaryQuery(dog, 2))).toBe(6);
      });
    });

    describe("Deck Served", () => {
      test("reports the tier split and the supply around the swiper", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { latitude: 0, longitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 }, // roughly 8 km
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.15, longitude: 0.15 }, // roughly 24 km
          ),
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { latitude: 0.2, longitude: 0.2 }, // roughly 31 km
          ),
        ]);

        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        expect(lastDeckServed()).toEqual({
          beyond_radius_count: 0,
          empty: false,
          primary_count: 2,
          radius_km: null,
          radius_step_km: null,
          recycled_count: 0,
          requested: LIMIT,
          same_gender_count: 1,
          served: 3,
          supply_10km: 1,
          supply_25km: 2,
          supply_50km: 3,
        });
      });

      test("an empty deck is reported as empty", async () => {
        const { dog } = await generateFakeUserWithDog(
          { gender: Gender.MALE, preferredMaxDistance: 5 },
          { latitude: 0, longitude: 0 },
        );

        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        expect(lastDeckServed()).toMatchObject({
          empty: true,
          radius_km: 5,
          served: 0,
          supply_10km: 0,
          supply_25km: 0,
          supply_50km: 0,
        });
      });

      test("a full page skips the supply probe", async () => {
        const { dog } = await generateFakeUserWithDog(
          { gender: Gender.MALE },
          { latitude: 0, longitude: 0 },
        );

        await Promise.all(
          Array.from({ length: LIMIT }).map(() =>
            generateFakeUserWithDog(
              { gender: Gender.FEMALE },
              { latitude: 0.05, longitude: 0.05 },
            ),
          ),
        );

        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        // Nothing was short, so nothing was counted.
        expect(lastDeckServed()).toMatchObject({
          empty: false,
          served: LIMIT,
          supply_10km: null,
          supply_25km: null,
          supply_50km: null,
        });
      });

      test("a radius that filters nothing is reported as no radius", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE, preferredMaxDistance: 300 },
            { latitude: 0, longitude: 0 },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 },
          ),
        ]);

        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        expect(lastDeckServed()).toMatchObject({
          // The slider is parked at the far end, so no dog was ever excluded
          // for being far away and the beyond radius tier never ran.
          beyond_radius_count: 0,
          radius_km: null,
          served: 1,
        });
      });

      test("supply is unknown when the swiper has no location", async () => {
        const [{ dog }] = await Promise.all([
          generateFakeUserWithDog(
            { gender: Gender.MALE },
            { latitude: null, longitude: null },
          ),
          generateFakeUserWithDog(
            { gender: Gender.FEMALE },
            { latitude: 0.05, longitude: 0.05 },
          ),
        ]);

        await SuggestionService.getPotentialMatches(dog, LIMIT, []);

        expect(lastDeckServed()).toMatchObject({
          served: 1,
          supply_10km: null,
          supply_25km: null,
          supply_50km: null,
        });
      });
    });
  });
});

/**
 * The deck widens in steps instead of jumping from the person's radius to the
 * whole world, and says what it measured while doing it.
 */
describe("SuggestionService radius steps", () => {
  // ST_DistanceSphere's earth: a degree of latitude, in kilometers.
  const KM_PER_DEGREE = 111.19;
  const HOME = { latitude: 10, longitude: 20 };

  /** A user this many kilometers due north of home. */
  const km = (distance: number) => ({
    latitude: HOME.latitude + distance / KM_PER_DEGREE,
    longitude: HOME.longitude,
  });

  const viewer = (dogData: Partial<Dog> = {}, userData = {}) =>
    generateFakeUserWithDog(
      { gender: Gender.MALE, preferredMaxDistance: 25, ...dogData },
      { ...HOME, city: "Ribeirão Preto", ...userData },
    );

  const female = (userData = {}, dogData: Partial<Dog> = {}) =>
    generateFakeUserWithDog({ gender: Gender.FEMALE, ...dogData }, userData);

  describe("getRadiusSteps", () => {
    test.each([
      [10, [25, 50, 100, 300]],
      [24, [25, 50, 100, 300]],
      [25, [50, 100, 300]],
      [40, [50, 100, 300]],
      [60, [100, 300]],
      [250, [300]],
    ])("a %i km preference widens through %j", (preferred, steps) => {
      expect(getRadiusSteps(preferred)).toEqual(steps);
    });
  });

  describe("getShortReason", () => {
    test.each([
      // Plenty of unswiped dogs near, the attribute prefs hid nearly all.
      [{ matching25km: 0, supply25km: 10, unswiped25km: 10 }, "filters"],
      [{ matching25km: 2, supply25km: 12, unswiped25km: 12 }, "filters"],
      [{ matching25km: 3, supply25km: 12, unswiped25km: 12 }, "sparse"],
      [{ matching25km: 0, supply25km: 500, unswiped25km: 400 }, "filters"],
      // Not enough dogs to blame the filters: the area is small.
      [{ matching25km: 0, supply25km: 9, unswiped25km: 9 }, "sparse"],
      // The viewer swiped through everyone nearby: sparse, never filters.
      [{ matching25km: 0, supply25km: 15, unswiped25km: 0 }, "sparse"],
      [{ matching25km: 0, supply25km: 29, unswiped25km: 9 }, "sparse"],
      [{ matching25km: 40, supply25km: 60, unswiped25km: 40 }, null],
      [{ matching25km: 0, supply25km: 0, unswiped25km: 0 }, "sparse"],
      [{ matching25km: null, supply25km: null, unswiped25km: null }, null],
      [{ matching25km: null, supply25km: 12, unswiped25km: null }, "sparse"],
    ])("%j is %s", (input, reason) => {
      expect(getShortReason(input)).toBe(reason);
    });
  });

  describe("the ladder", () => {
    test("serves dogs in distance order across the steps, the far one last", async () => {
      const { dog } = await viewer();
      const [d10, d40, d90, d250, d3000] = await Promise.all(
        [10, 40, 90, 250, 3000].map((distance) => female(km(distance))),
      );

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items.map(({ id }) => id)).toEqual([
        d10!.dog.id,
        d40!.dog.id,
        d90!.dog.id,
        d250!.dog.id,
        d3000!.dog.id,
      ]);
      expect(items.map(({ deckTier }) => deckTier)).toEqual([
        "primary",
        "beyond_radius",
        "beyond_radius",
        "beyond_radius",
        "beyond_radius",
      ]);
      expect(lastDeckServed()).toMatchObject({
        beyond_radius_count: 4,
        primary_count: 1,
        radius_step_km: 20_000,
      });
    });

    test("holds the 3,000 km dog back until the 300 km step is used up", async () => {
      const { dog } = await viewer();
      const [d10, d40, d90, d250, d3000] = await Promise.all(
        [10, 40, 90, 250, 3000].map((distance) => female(km(distance))),
      );

      const first = await SuggestionService.getDeck(dog, 4, []);

      expect(first.items.map(({ id }) => id)).toEqual([
        d10!.dog.id,
        d40!.dog.id,
        d90!.dog.id,
        d250!.dog.id,
      ]);
      expect(lastDeckServed()).toMatchObject({ radius_step_km: 300 });

      const second = await SuggestionService.getDeck(
        dog,
        4,
        first.items.map(({ id }) => id),
      );

      expect(second.items.map(({ id }) => id)).toEqual([d3000!.dog.id]);
    });

    test("climbs every bounded rung in one query", async () => {
      const { dog } = await viewer();
      await Promise.all(
        [10, 40, 90, 250].map((distance) => female(km(distance))),
      );
      const queries = jest.spyOn(prisma, "$queryRaw");

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toHaveLength(4);
      // Primary, ONE bounded query for 50/100/300 km, the unbounded step
      // (the page is short), the two fallbacks and the supply probe.
      expect(queries).toHaveBeenCalledTimes(6);
      queries.mockRestore();
    });

    test("stops widening the moment the page is full", async () => {
      const { dog } = await viewer();
      await Promise.all([10, 40, 90].map((distance) => female(km(distance))));
      const queries = jest.spyOn(prisma, "$queryRaw");

      const { items } = await SuggestionService.getDeck(dog, 2, []);

      // The primary tier and the 50 km step, and nothing after a full page: no
      // 100 km, 300 km or unbounded query, and no supply probe.
      expect(items).toHaveLength(2);
      expect(queries).toHaveBeenCalledTimes(2);
      expect(lastDeckServed()).toMatchObject({ radius_step_km: 50 });
      queries.mockRestore();
    });

    test("never widens for a person with no radius", async () => {
      const { dog } = await viewer({ preferredMaxDistance: null });
      await female(km(3000));
      const queries = jest.spyOn(prisma, "$queryRaw");

      const { items, meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      // Everyone is already inside "no radius": the primary tier, the two
      // fallbacks that follow it and the supply probe, nothing more.
      expect(items.map(({ deckTier }) => deckTier)).toEqual(["primary"]);
      expect(queries).toHaveBeenCalledTimes(4);
      expect(meta.preferredRadiusKm).toBeNull();
      expect(lastDeckServed()).toMatchObject({ radius_step_km: null });
      queries.mockRestore();
    });

    test("does not climb a ladder for a viewer with no location", async () => {
      const { dog } = await viewer({}, { latitude: null, longitude: null });
      await female(km(10));
      await female(km(3000));
      const queries = jest.spyOn(prisma, "$queryRaw");

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      // With nothing to measure from, every radius lets everyone through, so
      // the primary tier has them all and no rung is worth a query.
      expect(items).toHaveLength(2);
      expect(items.map(({ deckTier }) => deckTier)).toEqual([
        "primary",
        "primary",
      ]);
      // Primary, same gender and recycled: no rung ran, and with no location
      // there is no supply to count.
      expect(queries).toHaveBeenCalledTimes(3);
      expect(lastDeckServed()).toMatchObject({ radius_step_km: null });
      queries.mockRestore();
    });
  });

  // From 100 km up, 300 is the only rung left, which leaves nothing to order.
  // Both ends of the range the slider can produce that for.
  describe("a radius with a single step left", () => {
    test.each([100, 294])(
      "a %i km preference widens to 300 km on a short deck",
      async (preferredMaxDistance) => {
        const { dog } = await viewer({ preferredMaxDistance });
        const near = await female(km(10));
        const widened = await female(km(298));
        const queries = jest.spyOn(prisma, "$queryRaw");

        const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

        expect(items.map(({ id }) => id)).toEqual([
          near.dog.id,
          widened.dog.id,
        ]);
        expect(items.map(({ deckTier }) => deckTier)).toEqual([
          "primary",
          "beyond_radius",
        ]);
        expect(lastDeckServed()).toMatchObject({ radius_step_km: 300 });
        // Primary, the 300 km step, the unbounded step, the two fallbacks and
        // the supply probe.
        expect(queries).toHaveBeenCalledTimes(6);
        queries.mockRestore();
      },
    );
  });

  describe("dogs with no location", () => {
    test("are not inside anyone's radius, but still turn up last, with no radius left", async () => {
      const { dog } = await viewer();
      const [near, unplaced] = await Promise.all([
        female(km(10)),
        female({ latitude: null, longitude: null }),
      ]);

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items.map(({ id, deckTier }) => [id, deckTier])).toEqual([
        [near.dog.id, "primary"],
        [unplaced.dog.id, "beyond_radius"],
      ]);
      expect(items[1]?.distance).toBeNull();
    });

    test("stay out of a full primary deck", async () => {
      const { dog } = await viewer();
      await female({ latitude: null, longitude: null });
      const near = await female(km(5));

      const { items } = await SuggestionService.getDeck(dog, 1, []);

      expect(items.map(({ id }) => id)).toEqual([near.dog.id]);
    });
  });

  describe("the bounding box", () => {
    test("keeps a dog just inside the radius", async () => {
      const { dog } = await viewer();
      const edge = await female(km(24.9));

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([
        expect.objectContaining({ deckTier: "primary", id: edge.dog.id }),
      ]);
    });

    test("drops a dog just outside the radius from the primary tier", async () => {
      const { dog } = await viewer();
      const outside = await female(km(26));

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([
        expect.objectContaining({
          deckTier: "beyond_radius",
          id: outside.dog.id,
        }),
      ]);
    });

    test("sees across the antimeridian", async () => {
      const { dog } = await viewer({}, { latitude: 0, longitude: 179.9 });
      // 0.2 degrees of longitude on the equator, about 22 km, on the other side.
      const across = await female({ latitude: 0, longitude: -179.9 });

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([
        expect.objectContaining({ deckTier: "primary", id: across.dog.id }),
      ]);
    });

    test("sees across a pole", async () => {
      const { dog } = await viewer({}, { latitude: 89.9, longitude: 0 });
      // Same latitude, the opposite meridian: 0.2 degrees over the pole.
      const across = await female({ latitude: 89.9, longitude: 180 });

      const { items } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([
        expect.objectContaining({ deckTier: "primary", id: across.dog.id }),
      ]);
    });

    test("agrees with the exact distance on every dog in a ring", async () => {
      const { dog } = await viewer({ preferredMaxDistance: 50 });
      // Dogs around the viewer at 45 and 55 km, in four directions.
      const bearings = [
        { dLat: 1, dLng: 0 },
        { dLat: -1, dLng: 0 },
        { dLat: 0, dLng: 1 },
        { dLat: 0, dLng: -1 },
      ];
      const ring = await Promise.all(
        [45, 55].flatMap((distance) =>
          bearings.map(({ dLat, dLng }) =>
            female({
              latitude: HOME.latitude + (dLat * distance) / KM_PER_DEGREE,
              longitude:
                HOME.longitude +
                (dLng * distance) /
                  (KM_PER_DEGREE * Math.cos((HOME.latitude * Math.PI) / 180)),
            }),
          ),
        ),
      );

      const { items } = await SuggestionService.getDeck(dog, LIMIT * 2, []);
      const primary = new Set(
        items
          .filter(({ deckTier }) => deckTier === "primary")
          .map(({ id }) => id),
      );

      expect(primary).toEqual(
        new Set(ring.slice(0, 4).map(({ dog: ringDog }) => ringDog.id)),
      );
    });
  });

  test("measures the radius from where the request says the person is", async () => {
    // Their location is saved while the deck is loading, so the row has moved
    // on from the one the request was built with.
    const { dog } = await viewer({}, km(3000));
    const near = await female(km(10));

    const { items } = await SuggestionService.getDeck(dog, LIMIT, [], {
      city: null,
      ...HOME,
    });

    expect(items).toEqual([
      expect.objectContaining({ deckTier: "primary", id: near.dog.id }),
    ]);
  });

  // Postgres may stop looking at the values of a query it has run a few times.
  // For a radius that costs a lookup per dog in the city.
  test("keeps planning for the real radius on a warm connection", async () => {
    const { dog } = await viewer({ preferredMaxDistance: 50 });
    // A quarter of 4,000 people around the viewer, the rest far away.
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "latitude", "longitude", "updatedAt")
      SELECT 'warm-' || n, 'warm-' || n || '@example.test',
        CASE WHEN n % 4 = 0 THEN ${HOME.latitude} ELSE -40 END + (n % 100) * 0.002,
        CASE WHEN n % 4 = 0 THEN ${HOME.longitude} ELSE 100 END + (n % 90) * 0.002,
        NOW()
      FROM generate_series(1, 4000) AS n`;
    await prisma.$executeRaw`
      INSERT INTO "Dog" ("id", "name", "gender", "userId", "updatedAt")
      SELECT "id", 'Warm', 'FEMALE', "id", NOW() FROM "User" WHERE "id" LIKE 'warm-%'`;
    await prisma.$executeRaw`
      INSERT INTO "Image" ("id", "url", "dogId", "position", "status", "updatedAt")
      SELECT "id", 'https://example.test', "id", 0, 'APPROVED', NOW() FROM "Dog" WHERE "id" LIKE 'warm-%'`;
    await prisma.$executeRaw`ANALYZE "User", "Dog", "Image"`;
    // Earlier tests ran the same SQL on this connection while the tables were
    // nearly empty, and Postgres counts those runs too. The comment makes it a
    // statement of its own.
    const query = Prisma.sql`/* warm */ ${await primaryQuery(dog, LIMIT)}`;

    const plans = await prisma.$transaction(async (connection) => {
      for (let run = 0; run < 8; run++) {
        // oxlint-disable-next-line no-await-in-loop -- One connection, one run after the other, is what makes it warm.
        await connection.$queryRaw(query);
      }

      return connection.$queryRaw`
        SELECT "generic_plans"::int AS "blind" FROM "pg_prepared_statements"
        WHERE "statement" = ${query.text}`;
    });

    expect(plans).toEqual([{ blind: 0 }]);
  });

  describe("deck meta", () => {
    test("measures no supply on a full deck inside the radius", async () => {
      const { dog } = await viewer();
      await Promise.all([5, 8, 12].map((distance) => female(km(distance))));

      const { meta } = await SuggestionService.getDeck(dog, 2, []);

      expect(meta).toEqual({
        city: "Ribeirão Preto",
        farthestServedKm: expect.closeTo(8, 0),
        preferredRadiusKm: 25,
        reachedAnywhere: false,
        reason: null,
        supply: null,
      });
    });

    test("reports how far the deck had to go, and the city it is new in", async () => {
      const { dog } = await viewer();
      await Promise.all([10, 48].map((distance) => female(km(distance))));

      const { meta } = await SuggestionService.getDeck(dog, 2, []);

      // Full after the 50 km step: no probe was needed, the city came from the
      // lookup the ladder made.
      expect(meta.city).toBe("Ribeirão Preto");
      expect(meta.farthestServedKm).toBeCloseTo(48, 0);
      expect(meta.preferredRadiusKm).toBe(25);
      expect(meta.supply).toBeNull();
      expect(meta.reason).toBeNull();
    });

    test("calls tight filters what they are", async () => {
      const { dog } = await viewer({ preferredColor: Color.BLACK });
      // Twelve dogs a few kilometers away, every one the wrong color.
      await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          female(km(1.5 + index), { color: Color.WHITE }),
        ),
      );

      const { items, meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([]);
      expect(meta).toEqual({
        city: "Ribeirão Preto",
        farthestServedKm: null,
        preferredRadiusKm: 25,
        reachedAnywhere: true,
        reason: "filters",
        supply: { within10km: 9, within25km: 12, within50km: 12 },
      });
    });

    test("calls a viewer who swiped through the neighbourhood sparse, not filtered", async () => {
      const { dog } = await viewer({ preferredColor: Color.BLACK });
      // Fifteen dogs nearby, every one already swiped on.
      const neighbours = await Promise.all(
        Array.from({ length: 15 }, (_, index) =>
          female(km(1.5 + index), { color: Color.WHITE }),
        ),
      );
      await prisma.interest.createMany({
        data: neighbours.map(({ dog: neighbour }) => ({
          requesterId: dog.id,
          responderId: neighbour.id,
          swipeType: SwipeType.NOT_INTERESTED,
        })),
      });

      const { meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(meta.reason).toBe("sparse");
      expect(meta.supply?.within25km).toBe(15);
    });

    test("does not offer a wider radius once the deck already reached anywhere", async () => {
      const { dog } = await viewer();
      await female(km(3000));

      const { meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(meta.reachedAnywhere).toBe(true);
    });

    test("calls a thin city sparse, with the real count", async () => {
      const { dog } = await viewer();
      await Promise.all([3, 9, 20].map((distance) => female(km(distance))));

      const { items, meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toHaveLength(3);
      expect(meta.reason).toBe("sparse");
      expect(meta.supply).toEqual({
        within10km: 2,
        within25km: 3,
        within50km: 3,
      });
    });

    test("does not pad an empty town with anything", async () => {
      const { dog } = await viewer();

      const { items, meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(items).toEqual([]);
      expect(meta.reason).toBe("sparse");
      expect(meta.supply).toEqual({
        within10km: 0,
        within25km: 0,
        within50km: 0,
      });
      expect(meta.farthestServedKm).toBeNull();
    });

    test("has no reason for a viewer it cannot place", async () => {
      const { dog } = await viewer({}, { latitude: null, longitude: null });

      const { meta } = await SuggestionService.getDeck(dog, LIMIT, []);

      expect(meta.reason).toBeNull();
      expect(meta.supply).toBeNull();
    });
  });

  test("getPotentialMatches is the same dogs without the meta", async () => {
    const { dog } = await viewer();
    await female(km(10));

    const items = await SuggestionService.getPotentialMatches(dog, LIMIT, []);

    expect(items).toHaveLength(1);
    expect(Array.isArray(items)).toBe(true);
  });
});
