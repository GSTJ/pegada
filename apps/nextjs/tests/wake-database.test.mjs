import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

import { NextRequest } from "next/server.js";

import { initTRPC } from "@trpc/server";

/**
 * A signed-out app opens with `echo.get`, and the route uses that call to wake
 * a sleeping database once the response is out. This runs the real route file
 * with its imports swapped for the stand-ins below, because `after` only works
 * inside a Next request and the real client needs a database.
 */
const state = {};

const t = initTRPC.create();
const appRouter = t.router({
  echo: t.router({ get: t.procedure.query(() => "echo") }),
  breed: t.router({ all: t.procedure.query(() => "breeds") }),
});

/** Like Prisma's own promises, this runs nothing until it is chained. */
const $queryRaw = () => ({
  catch: (onError) => {
    state.queries += 1;

    return state.databaseDown
      ? Promise.reject(new Error("database unreachable")).catch(onError)
      : Promise.resolve();
  },
});

const standIns = {
  "next/server": { after: (task) => state.afterResponse.push(task) },
  "@pegada/api": { appRouter, createTRPCContext: () => ({}) },
  "@pegada/api/shared/config": { config: { NODE_ENV: "test" } },
  "@pegada/api/trpc": {
    getSession: (bearer) => (bearer ? { user: { id: "user" } } : null),
  },
  "@pegada/database": { prisma: { $queryRaw } },
  "@pegada/shared/types/types": {
    RequestHeaders: {
      Authorization: "authorization",
      XAppVersion: "x-app-version",
    },
  },
  "@/lib/rate-limit": {
    createRateLimiter: () => ({}),
    checkRateLimit: () =>
      Promise.resolve({
        allowed: !state.rateLimited,
        limit: 15,
        remaining: 0,
        reset: 0,
      }),
  },
};

globalThis.standIns = standIns;

registerHooks({
  resolve: (specifier, context, nextResolve) => {
    if (!(specifier in standIns)) return nextResolve(specifier, context);

    const source = Object.keys(standIns[specifier])
      .map(
        (name) =>
          `export const ${name} = globalThis.standIns["${specifier}"].${name};`,
      )
      .join("\n");

    return {
      shortCircuit: true,
      url: `data:text/javascript,${encodeURIComponent(source)}`,
    };
  },
});

const { GET: handler } = await import("../src/app/api/trpc/[trpc]/route.ts");

const APP = { "x-app-version": "1.7.4" };

/** Calls the route, then runs whatever it left for after the response. */
const call = async (procedures, headers) => {
  const response = await handler(
    new NextRequest(`https://www.pegada.app/api/trpc/${procedures}?batch=1`, {
      headers,
    }),
  );
  const result = {
    status: response.status,
    body: await response.text(),
    queriesBeforeResponse: state.queries,
  };

  await Promise.all(state.afterResponse.map((task) => task()));

  return result;
};

beforeEach(() => {
  Object.assign(state, {
    afterResponse: [],
    databaseDown: false,
    queries: 0,
    rateLimited: false,
  });
});

test("a signed-out app launch wakes the database after the response", async () => {
  const { status, queriesBeforeResponse } = await call("echo.get", APP);

  assert.equal(status, 200);
  assert.equal(queriesBeforeResponse, 0);
  assert.equal(state.queries, 1);
});

test("a batch that includes echo.get wakes it too", async () => {
  await call("breed.all,echo.get", APP);

  assert.equal(state.queries, 1);
});

for (const [name, procedures, headers] of [
  ["a signed-in launch", "echo.get", { ...APP, authorization: "Bearer token" }],
  ["a caller without the app version header", "echo.get", {}],
  ["another procedure", "breed.all", APP],
]) {
  test(`${name} does not wake it`, async () => {
    const { status } = await call(procedures, headers);

    assert.equal(status, 200);
    assert.equal(state.queries, 0);
  });
}

test("a rate limited caller does not wake it", async () => {
  state.rateLimited = true;

  const { status } = await call("echo.get", APP);

  assert.equal(status, 429);
  assert.equal(state.queries, 0);
});

test("a failed wake leaves the response as it was", async () => {
  const healthy = await call("echo.get", APP);

  state.databaseDown = true;
  state.afterResponse = [];
  state.queries = 0;

  assert.deepEqual(await call("echo.get", APP), healthy);
  assert.equal(state.queries, 1);
});
