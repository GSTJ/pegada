import type { Prisma } from "@prisma/client";

import { randomUUID } from "node:crypto";

import { faker } from "@faker-js/faker";
import { PlanType } from "@prisma/client";

import prisma from "..";
import { breedData } from "./breed-data";

type CreateUser = Parameters<typeof prisma.user.create>[0];
export const generateFakeUserWithDog = async (
  dogData?: Partial<Prisma.DogCreateNestedManyWithoutUserInput["create"]>,
  userData?: Partial<CreateUser["data"]>,
  _withBlurHash = false,
) => {
  // oxlint-disable-next-line no-unassigned-vars -- assigned in commented-out code below (kept as stub for future blurhash work)
  let blurhash: string | undefined;

  // Written out because faker deprecated its LoremFlickr helper, which printed
  // a stack trace for every user a test seeded, and `faker.image.url()` has no
  // dogs to offer the dev seed.
  const url = `https://loremflickr.com/1920/1080/dogs?lock=${faker.number.int()}`;

  // if (withBlurHash) {
  //   const urlArrayBuffer = await fetch(url).then((res) => res.arrayBuffer())

  //   blurhash = await ImageService.createBlurhash({
  //     arrayBuffer: urlArrayBuffer,
  //   })
  // }

  const user = await prisma.user.create({
    data: {
      // Not faker: it repeats an address now and then, and the column is unique,
      // so a test failed for no reason.
      email: `${randomUUID()}@test`,
      latitude: faker.location.latitude({
        max: -13,
        min: -14,
        precision: 6,
      }),
      longitude: faker.location.longitude({
        max: -38,
        min: -39,
        precision: 6,
      }),
      state: faker.location.state(),
      city: faker.location.city(),
      country: faker.location.country(),
      plan: PlanType.FREE,
      ...userData,
      dogs: {
        create: {
          name: faker.person.firstName(),
          gender: Math.random() > 0.5 ? "MALE" : "FEMALE",
          bio: faker.lorem.paragraph(),
          images: {
            create: {
              position: 0,
              status: "APPROVED",
              blurhash,
              url,
            },
          },
          breed: {
            connect: { id: faker.helpers.arrayElement(breedData).id ?? "" },
          },
          ...(dogData as Partial<Prisma.DogCreateWithoutUserInput>),
        },
      },
    },
    include: {
      dogs: {
        include: {
          images: true,
        },
      },
    },
  });

  const [dog] = user.dogs;
  if (!dog) throw new Error("Fake user was created without a dog");

  return { user, dog };
};
