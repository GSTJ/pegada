import type { AppRouter, RouterOutputs } from "@pegada/api";

import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink } from "@trpc/client";

import { matchListLink } from "./match-list-link";

type MatchList = RouterOutputs["match"]["getAll"];

const match = (id: string, content: string) =>
  ({
    id,
    dog: { id: `dog-${id}`, birthDate: new Date(0) },
    lastMessage: { content, createdAt: new Date(0) },
  }) as unknown as MatchList[number];

/** Superjson in small: a new Date for every date, on every answer. */
const transformer = {
  serialize: (value: unknown) => JSON.stringify(value),
  deserialize: (json: string) =>
    JSON.parse(json, (key, value) =>
      key.endsWith("At") || key.endsWith("Date") ? new Date(value) : value,
    ),
};

/**
 * The app's client against a server that names a list by its content, through
 * the real batch link so dates are parsed anew on every answer.
 */
const setup = ({ hasFingerprints = true } = {}) => {
  const server = {
    matches: [match("rex", "hello"), match("luna", "oi")],
    hasFingerprints,
    isDown: false,
    /** Runs once, after the server has answered and before the app hears it. */
    beforeDelivery: undefined as (() => unknown) | undefined,
    answers: [] as string[],
  };

  const answer = (path: string, input: { fingerprint?: string }) => {
    if (path === "match.getAll") {
      server.answers.push("list");
      return { result: { data: transformer.serialize(server.matches) } };
    }

    if (!server.hasFingerprints) {
      server.answers.push("not found");
      const error = { message: "", code: -32004, data: { code: "NOT_FOUND" } };
      return { error: transformer.serialize(error) };
    }

    const fingerprint = JSON.stringify(server.matches);
    const changed = input.fingerprint !== fingerprint;
    server.answers.push(changed ? "list" : "unchanged");
    return {
      result: {
        data: transformer.serialize(
          changed
            ? { changed, fingerprint, matches: server.matches }
            : { changed },
        ),
      },
    };
  };

  const trpc = createTRPCClient<AppRouter>({
    links: [
      matchListLink,
      httpBatchLink({
        url: "http://api.test/trpc",
        transformer,
        fetch: async (url) => {
          if (server.isDown) throw new TypeError("Network request failed");

          const { pathname, searchParams } = new URL(url as string);
          const { 0: input } = JSON.parse(searchParams.get("input") ?? "{}");
          const body = answer(
            pathname.replace("/trpc/", ""),
            input ? transformer.deserialize(input) : {},
          );

          const { beforeDelivery } = server;
          server.beforeDelivery = undefined;
          await beforeDelivery?.();

          return new Response(JSON.stringify([body]));
        },
      }),
    ],
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const query = {
    queryKey: ["matches"],
    queryFn: () => trpc.match.getAll.query(),
  };
  const observer = new QueryObserver<MatchList>(queryClient, query);

  return {
    server,
    fetchList: query.queryFn,
    poll: async () => (await observer.refetch()).data,
    patch: (update: (matches: MatchList) => MatchList) =>
      queryClient.setQueryData<MatchList>(
        query.queryKey,
        (matches) => matches && update(matches),
      ),
  };
};

describe("polling a list that did not change", () => {
  it("downloads it once and keeps the same object", async () => {
    const { server, poll } = setup();

    const first = await poll();
    const second = await poll();

    expect(first).toStrictEqual(server.matches);
    expect(second).toBe(first);
    expect(server.answers).toStrictEqual(["list", "unchanged"]);
  });

  it("still keeps the same object after one match changed", async () => {
    const { server, poll } = setup();
    await poll();

    server.matches = [match("rex", "new"), match("luna", "oi")];
    const changed = await poll();

    expect(changed).toStrictEqual(server.matches);
    await expect(poll()).resolves.toBe(changed);
    expect(server.answers).toStrictEqual(["list", "list", "unchanged"]);
  });
});

describe("a list the app patched itself", () => {
  const sent = [match("rex", "sent from here"), match("luna", "oi")];

  it("is replaced by the server's once the server has the message", async () => {
    const { server, poll, patch } = setup();
    await poll();

    patch(() => sent);
    server.matches = [match("rex", "sent and saved"), match("luna", "oi")];

    await expect(poll()).resolves.toStrictEqual(server.matches);
  });

  it("is replaced by the server's when the server never changed", async () => {
    const { server, poll, patch } = setup();
    await poll();

    patch(() => []);

    await expect(poll()).resolves.toStrictEqual(server.matches);
    expect(server.answers).toStrictEqual(["list", "unchanged"]);
  });

  it("recovers from a poll that was answered before the message", async () => {
    const { server, poll, patch } = setup();
    await poll();

    server.beforeDelivery = () => {
      server.matches = sent;
      patch(() => sent);
    };
    await poll();

    await expect(poll()).resolves.toStrictEqual(sent);
  });
});

test("a slow poll answers with the list it asked about, not a newer one", async () => {
  const { server, fetchList } = setup();
  const first = await fetchList();
  const newer = [match("rex", "newer")];

  // Told "unchanged" about the first list while another fetch gets a newer one.
  server.beforeDelivery = async () => {
    server.matches = newer;
    await expect(fetchList()).resolves.toStrictEqual(newer);
  };

  await expect(fetchList()).resolves.toBe(first);
  await expect(fetchList()).resolves.toStrictEqual(newer);
  expect(server.answers).toStrictEqual([
    "list",
    "unchanged",
    "list",
    "unchanged",
  ]);
});

test("keeps the list through a dropped poll and stays cheap after it", async () => {
  const { server, poll } = setup();
  const first = await poll();

  server.isDown = true;
  await expect(poll()).resolves.toBe(first);

  server.isDown = false;
  await expect(poll()).resolves.toBe(first);
  expect(server.answers).toStrictEqual(["list", "unchanged"]);
});

test("works against a server without fingerprints, and asks it only once", async () => {
  const { server, poll } = setup({ hasFingerprints: false });

  await expect(poll()).resolves.toStrictEqual(server.matches);
  await expect(poll()).resolves.toStrictEqual(server.matches);
  expect(server.answers).toStrictEqual(["not found", "list", "list"]);
});
