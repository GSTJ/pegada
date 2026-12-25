import type { AppRouter, RouterOutputs } from "@pegada/api";

import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCQueryUtils } from "@trpc/react-query";

import { forgetMatchList, matchListLink } from "@/contexts/match-list-link";

export type MatchList = RouterOutputs["match"]["getAll"];

export const match = (id: string, content: string) =>
  ({
    id,
    dog: { id: `dog-${id}`, birthDate: new Date(0) },
    lastMessage: { content, createdAt: new Date(0) },
  }) as unknown as MatchList[number];

/** Superjson in small: a new Date for every date, on every answer. */
const transformer = {
  serialize: (value: unknown) => JSON.stringify(value ?? null),
  deserialize: (json: string) =>
    JSON.parse(json, (key, value) =>
      key.endsWith("At") || key.endsWith("Date") ? new Date(value) : value,
    ),
};

/**
 * The app's tRPC client and React Query cache against a small server that
 * names a list by its content. Only the socket is fake.
 */
export const createMatchListApp = () => {
  forgetMatchList();

  const server = {
    matches: [match("rex", "hello"), match("luna", "oi")],
    /** False is a server from before `getAllIfChanged`. */
    hasFingerprints: true,
    isDown: false,
    /** Runs once, after the server has answered and before the app hears it. */
    beforeDelivery: undefined as (() => unknown) | undefined,
    /** What each request for the list was answered with. */
    answers: [] as string[],
    /** The other procedures a test needs. One that throws answers a 500. */
    procedures: {} as Record<string, (input: unknown) => unknown>,
  };

  const answerIfChanged = (input: unknown) => {
    const fingerprint = JSON.stringify(server.matches);
    const isSame =
      (input as { fingerprint?: string }).fingerprint === fingerprint;
    server.answers.push(isSame ? "unchanged" : "list");

    return isSame
      ? { changed: false }
      : { changed: true, fingerprint, matches: server.matches };
  };

  const answer = (path: string, input: unknown) => {
    const procedures: typeof server.procedures = {
      "match.getAll": () => {
        server.answers.push("list");
        return server.matches;
      },
      ...(server.hasFingerprints && {
        "match.getAllIfChanged": answerIfChanged,
      }),
      ...server.procedures,
    };
    const fail = (code: string) => ({
      error: transformer.serialize({ message: code, code: -1, data: { code } }),
    });

    const procedure = procedures[path];
    if (!procedure) {
      server.answers.push("not found");
      return fail("NOT_FOUND");
    }

    try {
      return { result: { data: transformer.serialize(procedure(input)) } };
    } catch {
      return fail("INTERNAL_SERVER_ERROR");
    }
  };

  const client = createTRPCClient<AppRouter>({
    links: [
      matchListLink,
      httpBatchLink({
        url: "http://api.test/trpc",
        transformer,
        fetch: async (url, options) => {
          if (server.isDown) throw new TypeError("Network request failed");

          const { pathname, searchParams } = new URL(url as string);
          const inputs = JSON.parse(
            (options?.body as string) ?? searchParams.get("input") ?? "{}",
          );
          const body = pathname
            .replace("/trpc/", "")
            .split(",")
            .map((path, index) =>
              answer(path, transformer.deserialize(inputs[index] ?? "null")),
            );

          const { beforeDelivery } = server;
          server.beforeDelivery = undefined;
          await beforeDelivery?.();

          return new Response(JSON.stringify(body));
        },
      }),
    ],
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const utils = createTRPCQueryUtils({ queryClient, client });
  // What the Messages tab mounts, under the key every other screen writes to.
  const messagesTab = new QueryObserver<MatchList>(queryClient, {
    queryKey: [["match", "getAll"], { type: "query" }],
    queryFn: () => client.match.getAll.query(),
  });

  return {
    server,
    client,
    queryClient,
    messagesTab,
    /** What `getTrcpContext()` gives the screens. */
    context: {
      client,
      likes: utils.likes,
      match: utils.match,
      message: utils.message,
    },
    /** One tick of the Messages tab. Resolves to what the screen then shows. */
    poll: async () => {
      const { data } = await messagesTab.refetch();
      return data;
    },
    shown: () => utils.match.getAll.getData(),
  };
};
