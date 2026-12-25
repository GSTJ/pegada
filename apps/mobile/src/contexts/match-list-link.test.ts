import { createMatchListApp, match } from "../../jest/match-list-app";
import { forgetMatchList } from "./match-list-link";

describe("polling a list that did not change", () => {
  it("downloads it once and keeps the same object", async () => {
    const { server, poll } = createMatchListApp();

    const first = await poll();
    const second = await poll();

    expect(first).toStrictEqual(server.matches);
    expect(second).toBe(first);
    expect(server.answers).toStrictEqual(["list", "unchanged"]);
  });

  it("still keeps the same object after one match changed", async () => {
    const { server, poll } = createMatchListApp();
    await poll();

    server.matches = [match("rex", "new"), match("luna", "oi")];
    const changed = await poll();

    expect(changed).toStrictEqual(server.matches);
    await expect(poll()).resolves.toBe(changed);
    expect(server.answers).toStrictEqual(["list", "list", "unchanged"]);
  });
});

describe("polls that go wrong", () => {
  it("answers a slow one with the list it asked about, not a newer one", async () => {
    const { server, client } = createMatchListApp();
    const first = await client.match.getAll.query();
    const newer = [match("rex", "newer")];

    // Told "unchanged" about the first list while another gets a newer one.
    server.beforeDelivery = async () => {
      server.matches = newer;
      await expect(client.match.getAll.query()).resolves.toStrictEqual(newer);
    };

    await expect(client.match.getAll.query()).resolves.toBe(first);
    await expect(client.match.getAll.query()).resolves.toStrictEqual(newer);
    expect(server.answers).toStrictEqual([
      "list",
      "unchanged",
      "list",
      "unchanged",
    ]);
  });

  it("keeps the list through a dropped one, and the next is still cheap", async () => {
    const { server, poll } = createMatchListApp();
    const first = await poll();

    server.isDown = true;
    await expect(poll()).resolves.toBe(first);

    server.isDown = false;
    await expect(poll()).resolves.toBe(first);
    expect(server.answers).toStrictEqual(["list", "unchanged"]);
  });

  it("fails alone when the rest of its batch succeeds", async () => {
    const { server, client, messagesTab, poll } = createMatchListApp();
    const first = await poll();
    const count = { count: 3, capped: false };
    const { procedures } = server;
    server.procedures = {
      "likes.count": () => count,
      "match.getAllIfChanged": () => {
        throw new Error("database is waking up");
      },
    };

    const [list, likes] = await Promise.all([
      messagesTab.refetch(),
      client.likes.count.query(),
    ]);

    expect(likes).toStrictEqual(count);
    // The failure reaches the screen as one, and is not taken for a server
    // that lacks the procedure.
    expect(list.isError).toBe(true);
    expect(list.data).toBe(first);
    server.procedures = procedures;
    await expect(poll()).resolves.toBe(first);
    expect(server.answers).toStrictEqual(["list", "unchanged"]);
  });
});

describe("a server without fingerprints", () => {
  it("gets the old request, after being asked only once", async () => {
    const { server, poll } = createMatchListApp();
    server.hasFingerprints = false;

    await expect(poll()).resolves.toStrictEqual(server.matches);
    await expect(poll()).resolves.toStrictEqual(server.matches);
    expect(server.answers).toStrictEqual(["not found", "list", "list"]);
  });

  it("can take over in the middle of a session, next to other requests", async () => {
    const { server, client, poll } = createMatchListApp();
    await poll();
    await poll();

    server.hasFingerprints = false;
    server.matches = [match("rex", "sent after the rollback")];
    server.procedures = { "likes.count": () => ({ count: 1 }) };

    const [list, likes] = await Promise.all([
      poll(),
      client.likes.count.query(),
    ]);

    expect(list).toStrictEqual(server.matches);
    expect(likes).toStrictEqual({ count: 1 });
    await expect(poll()).resolves.toStrictEqual(server.matches);
    expect(server.answers).toStrictEqual([
      "list",
      "unchanged",
      "not found",
      "list",
      "list",
    ]);
  });
});

test("a poll in the air at logout does not reach the next account", async () => {
  const { server, client } = createMatchListApp();

  server.beforeDelivery = forgetMatchList;
  await client.match.getAll.query();
  await client.match.getAll.query();

  // Both full: the second one had no list to name.
  expect(server.answers).toStrictEqual(["list", "list"]);
});
