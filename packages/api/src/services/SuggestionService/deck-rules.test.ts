import prisma from "@pegada/database";
import { breedData } from "@pegada/database/fixtures/breed-data";
import { generateFakeUserWithDog } from "@pegada/database/fixtures/generate-fake-user-with-dog";
import {
  Color,
  Dog,
  Gender,
  PlanType,
  Prisma,
  Size,
  SwipeType,
} from "@prisma/client";

import { getRadiusSteps, SuggestionService } from "./suggestion-service";

jest.mock("../../shared/analytics", () => ({ captureEvent: jest.fn() }));

/**
 * The deck's rules in plain code, next to a crowd that hits all of them, so the
 * query can be rewritten for speed without moving a single card.
 */

const HOME = { latitude: -23.55, longitude: -46.63 };
const DAY_MS = 24 * 60 * 60 * 1000;
const BUCKETS_KM = [
  10, 20, 30, 40, 50, 75, 100, 250, 500, 1000, 2500, 5000, 10000,
];
const PHOTOS = [
  ["APPROVED"],
  ["APPROVED", "PENDING"],
  ["APPROVED"],
  ["APPROVED", "REJECTED"],
  ["APPROVED", "APPROVED"],
  ["PENDING"],
  [],
] as const;
const [breedA, breedB] = breedData.map(({ id }) => id!);

type Member = {
  distance: number | null;
  dog: Prisma.DogCreateManyInput & { id: string };
  likedViewer: boolean;
  owner: Prisma.UserCreateManyInput & { lastActiveAt: Date | null };
  photos: readonly string[];
  /** Days since the viewer passed on it, "like", or null for never seen. */
  swiped: "like" | number | null;
  years: number | null;
};

/** Picked by index, never at random: a failure is the same failure twice. */
const pick = <T>(options: readonly T[], n: number, every = 1) =>
  options[Math.floor(n / every) % options.length]!;

/** The sphere `ST_DistanceSphere` measures on, in kilometers. */
const kmFromHome = (latitude: number | null, longitude: number | null) => {
  if (latitude === null || longitude === null) return null;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const chord =
    Math.sin(rad(latitude - HOME.latitude) / 2) ** 2 +
    Math.cos(rad(HOME.latitude)) *
      Math.cos(rad(latitude)) *
      Math.sin(rad(longitude - HOME.longitude) / 2) ** 2;

  return 2 * 6371.0087714 * Math.asin(Math.sqrt(chord));
};

const createMember = (n: number, now: number): Member => {
  const ago = (days: number) => new Date(now - days * DAY_MS);
  // Scrambled, so the id order is not the order they are written in.
  const id = `rule-${1000 + ((n * 7919) % 1009)}`;
  const reach = pick([0.03, 0.12, 0.35, 0.7, 2.5, 30], n);
  const latitude =
    n % 19 === 5 ? null : HOME.latitude + reach * Math.cos(n * 1.7);
  const longitude =
    n % 23 === 7 ? null : HOME.longitude + reach * Math.sin(n * 1.7);
  const years = pick([1, 4, 9, null], n, 5);

  return {
    distance: kmFromHome(latitude, longitude),
    dog: {
      banned: n % 41 === 3,
      birthDate: years === null ? null : ago(years * 366 + 30),
      breedId: pick([breedA, breedB, null], n, 4),
      color: pick([Color.BLACK, Color.BROWN, null], n, 2),
      deletedAt: n % 43 === 4 ? ago(0) : null,
      gender: pick([Gender.FEMALE, Gender.FEMALE, Gender.MALE], n, 7),
      id,
      name: id,
      size: pick([Size.SMALL, Size.LARGE, null], n, 8),
      userId: id,
    },
    likedViewer: n % 5 === 0,
    owner: {
      deletedAt: n % 47 === 6 ? ago(0) : null,
      email: `${id}@example.test`,
      id,
      // Whole days and plenty of nulls, so many of them tie.
      lastActiveAt: n % 4 === 1 ? null : ago(n % 3),
      latitude,
      longitude,
      plan: pick([PlanType.PREMIUM, PlanType.FREE, PlanType.FREE], n),
    },
    photos: pick(PHOTOS, n),
    swiped: pick([null, 40, null, "like", null, 2, null, null], n, 2),
    years,
  };
};

const createCrowd = async (viewerId: string) => {
  const now = Date.now();
  const crowd = Array.from({ length: 300 }, (_, n) => createMember(n, now));

  await prisma.user.createMany({ data: crowd.map(({ owner }) => owner) });
  await prisma.dog.createMany({ data: crowd.map(({ dog }) => dog) });
  await prisma.image.createMany({
    data: crowd.flatMap(({ dog, photos }) =>
      photos.map((status, position) => ({
        dogId: dog.id,
        position,
        status: status as "APPROVED",
        url: "https://example.test",
      })),
    ),
  });
  await prisma.interest.createMany({
    data: crowd
      .filter(({ likedViewer }) => likedViewer)
      .map(({ dog }) => ({
        requesterId: dog.id,
        responderId: viewerId,
        swipeType: SwipeType.INTERESTED,
      })),
  });
  await prisma.interest.createMany({
    data: crowd
      .filter(({ swiped }) => swiped !== null)
      .map(({ dog, swiped }) => ({
        requesterId: viewerId,
        responderId: dog.id,
        swipeType:
          swiped === "like" ? SwipeType.INTERESTED : SwipeType.NOT_INTERESTED,
        // An old like must not come back the way an old pass does.
        updatedAt: new Date(now - (swiped === 2 ? 2 : 40) * DAY_MS),
      })),
  });

  return crowd;
};

type Request = {
  limit: number;
  notIn: string[];
  placed: boolean;
  viewer: Dog;
};

const expectedDeck = (
  crowd: Member[],
  { limit, notIn, placed, viewer }: Request,
) => {
  const radius = placed ? viewer.preferredMaxDistance : null;
  const rungs = radius === null ? [] : getRadiusSteps(radius);
  const distanceTo = ({ distance }: Member) => (placed ? distance : null);
  // Something the other dog never filled in is unknown, never a mismatch.
  const fits = (wanted: unknown, actual: unknown) =>
    !wanted || !actual || wanted === actual;
  const within = (km: number | null) => (member: Member) =>
    km === null || (distanceTo(member) ?? Infinity) <= km;
  const opposite = ({ dog }: Member) => dog.gender !== viewer.gender;
  const unswiped = ({ swiped }: Member) => swiped === null;
  const oldPass = ({ swiped }: Member) => swiped === 40;

  const tiers = [
    { rules: [opposite, within(radius), unswiped], tier: "primary" },
    ...(radius === null
      ? []
      : [
          {
            rules: [opposite, within(rungs.at(-1)!), unswiped],
            rungs,
            tier: "beyond_radius",
          },
          { rules: [opposite, unswiped], tier: "beyond_radius" },
        ]),
    { rules: [within(radius), unswiped], tier: "same_gender" },
    { rules: [opposite, within(radius), oldPass], tier: "recycled_pass" },
  ];

  const bucketOf = (distance: number | null) => {
    if (distance === null) return BUCKETS_KM.length + 1;
    const bucket = BUCKETS_KM.findIndex((km) => distance < km);
    return bucket === -1 ? BUCKETS_KM.length : bucket;
  };

  const sortKey = (member: Member, tierRungs: number[]) => {
    const { lastActiveAt, plan } = member.owner;

    return [
      tierRungs.findIndex((km) => (distanceTo(member) ?? 0) <= km),
      plan === PlanType.PREMIUM && member.likedViewer ? 0 : 1,
      bucketOf(distanceTo(member)),
      lastActiveAt ? -lastActiveAt.getTime() : 0,
      Number(member.dog.id.slice("rule-".length)),
    ];
  };

  let left = crowd.filter(
    ({ dog, owner, photos, years }) =>
      !dog.banned &&
      !dog.deletedAt &&
      !owner.deletedAt &&
      photos.includes("APPROVED") &&
      !photos.includes("REJECTED") &&
      !notIn.includes(dog.id) &&
      fits(viewer.preferredColor, dog.color) &&
      fits(viewer.preferredSize, dog.size) &&
      fits(viewer.preferredBreedId, dog.breedId) &&
      (years ?? 0) <= (viewer.preferredMaxAge ?? 100),
  );
  const page: string[] = [];

  for (const { rules, rungs: tierRungs = [], tier } of tiers) {
    const served = left
      .filter((member) => rules.every((rule) => rule(member)))
      .map((member) => ({ key: sortKey(member, tierRungs), member }))
      .sort(({ key: a }, { key: b }) => {
        const at = a.findIndex((value, index) => value !== b[index]);
        return a[at]! - b[at]!;
      })
      .slice(0, limit - page.length)
      .map(({ member }) => member);

    page.push(...served.map(({ dog }) => `${dog.id} ${tier}`));
    left = left.filter((member) => !served.includes(member));
  }

  return page;
};

beforeEach(async () => {
  await prisma.image.deleteMany();
  await prisma.message.deleteMany();
  await prisma.match.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.dog.deleteMany();
  await prisma.user.deleteMany();
  await prisma.breed.deleteMany();
  await prisma.breed.createMany({ data: breedData });
});

afterAll(async () => {
  await prisma.$disconnect();
});

test("the deck is the dogs the rules say, in the order they say", async () => {
  const { dog, user } = await generateFakeUserWithDog(
    { gender: Gender.MALE },
    HOME,
  );
  const crowd = await createCrowd(dog.id);
  const filters: Partial<Dog>[] = [
    {},
    { preferredColor: Color.BROWN, preferredSize: Size.LARGE },
    { preferredBreedId: breedA, preferredMaxAge: 5 },
  ];
  const requests: Request[] = [true, false].flatMap((placed) =>
    [null, 5, 25, 90].flatMap((preferredMaxDistance, index) =>
      filters.map((preferences, turn) => ({
        limit: pick([10, 300, 1, 100], index + turn),
        notIn:
          turn === 1 ? crowd.slice(0, 40).map((member) => member.dog.id) : [],
        placed,
        viewer: { ...dog, ...preferences, preferredMaxDistance },
      })),
    ),
  );
  const seen = new Set<string>();

  /* oxlint-disable no-await-in-loop -- Where the viewer is sits in a row every request reads, so they go one by one. */
  for (const request of requests) {
    const { limit, notIn, placed, viewer } = request;
    await prisma.user.update({
      data: placed ? HOME : { latitude: null, longitude: null },
      where: { id: user.id },
    });

    const { items } = await SuggestionService.getDeck(viewer, limit, notIn);

    expect(items.map(({ deckTier, id }) => `${id} ${deckTier}`)).toEqual(
      expectedDeck(crowd, request),
    );
    for (const { deckTier } of items) seen.add(deckTier!);
  }
  /* oxlint-enable no-await-in-loop */

  // A crowd that stopped reaching a tier would pass by not testing it.
  expect([...seen].sort()).toEqual([
    "beyond_radius",
    "primary",
    "recycled_pass",
    "same_gender",
  ]);
});
