import type { AddressInfo, Server } from "node:net";

import { connect, createServer } from "node:net";

import { withConnectionTimeouts } from "@pegada/database/connection-url";

/** Longer than the 5 seconds Prisma waits by default. */
const WAKE_UP_MS = 6000;

jest.setTimeout(30_000);

describe("connecting to a database that is still waking up", () => {
  // oxlint-disable-next-line no-restricted-properties -- no env module exposes it, Prisma reads it by itself
  const databaseUrl = new URL(process.env.DATABASE_URL ?? "");
  let sleepyDatabase: Server;

  // Takes the connection right away and only starts talking after the wait,
  // which is what the real one does while it wakes.
  beforeAll(async () => {
    sleepyDatabase = createServer((client) => {
      client.on("error", () => client.destroy());

      setTimeout(() => {
        const database = connect(
          Number(databaseUrl.port),
          databaseUrl.hostname,
        );
        database.on("error", () => client.destroy());
        client.on("close", () => database.destroy());
        client.pipe(database).pipe(client);
      }, WAKE_UP_MS);
    });

    await new Promise<void>((resolve) => {
      sleepyDatabase.listen(0, "127.0.0.1", resolve);
    });
  });

  afterAll(() => {
    sleepyDatabase.close();
  });

  it("answers the first query instead of giving up", async () => {
    const slowUrl = new URL(databaseUrl);
    slowUrl.hostname = "127.0.0.1";
    slowUrl.port = String((sleepyDatabase.address() as AddressInfo).port);
    // oxlint-disable-next-line no-restricted-properties -- the client reads it on import
    process.env.DATABASE_URL = slowUrl.href;

    const { prisma } = await import("@pegada/database");

    await expect(prisma.$queryRaw`SELECT 1 AS up`).resolves.toStrictEqual([
      { up: 1 },
    ]);

    await prisma.$disconnect();
  });
});

describe("withConnectionTimeouts", () => {
  it("adds both timeouts, with or without other parameters", () => {
    expect(withConnectionTimeouts("postgresql://u:p@host/db")).toBe(
      "postgresql://u:p@host/db?connect_timeout=15&pool_timeout=20",
    );
    expect(
      withConnectionTimeouts("postgresql://u:p@host/db?sslmode=require"),
    ).toBe(
      "postgresql://u:p@host/db?sslmode=require&connect_timeout=15&pool_timeout=20",
    );
  });

  it("keeps a timeout the environment already sets", () => {
    expect(
      withConnectionTimeouts("postgresql://u:p@host/db?connect_timeout=30"),
    ).toBe("postgresql://u:p@host/db?connect_timeout=30&pool_timeout=20");
  });

  it("leaves a missing connection string to Prisma's own error", () => {
    expect(withConnectionTimeouts(undefined)).toBeUndefined();
  });
});
