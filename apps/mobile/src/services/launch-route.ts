import { getTrcpContext } from "@/contexts/trcp-context";
import { store } from "@/store";
import { Actions } from "@/store/reducers";
import { SceneName } from "@/types/scene-name";

import { sendError } from "./error-tracking";
import { getInitialRouteName, trackUser } from "./get-initial-route-name";
import { forgetLastSession, readLastDeck } from "./last-session";
import { getPendingDogProfile } from "./linking/handlers/pending-dog-profile";

export type InitialRoute = Awaited<ReturnType<typeof getInitialRouteName>>;

/**
 * Where the person belongs. On a cold start that can be two answers.
 *
 * Someone with cards left from the last session lands on them at once. The
 * server is asked in parallel, exactly as it always was, and its answer is
 * handed over when it arrives. Anyone else waits for that answer behind the
 * splash screen.
 *
 * `land` returns false once a newer decision has replaced this one.
 */
export const resolveRoute = async (
  land: (routeName: InitialRoute) => boolean,
  { isLaunch }: { isLaunch: boolean },
) => {
  let hasServerAnswer = false;
  let isOnLastDeck = false;

  const openOnLastDeck = async () => {
    // Landing uses up a shared /dog link, which would be lost if the server then
    // sent the person to sign in. These launches wait for the real answer.
    if (getPendingDogProfile()) return;

    const lastDeck = await readLastDeck();
    // Requests made in one turn answer as one. The version and session check
    // leaves first, so a slow deck cannot hold back an update wall.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    if (!lastDeck || hasServerAnswer) return;

    // The deck request does the same, so a profile opens without a request.
    for (const dog of lastDeck.dogs) {
      getTrcpContext().dog.get.setData({ id: dog.id }, dog);
    }

    store.dispatch(Actions.dogs.list.restore(lastDeck));
    isOnLastDeck = land(SceneName.Swipe);
  };

  const serverRouteName = getInitialRouteName();
  if (isLaunch) openOnLastDeck().catch(sendError);

  const routeName = await serverRouteName;
  hasServerAnswer = true;
  if (!land(routeName)) return;

  if (routeName !== SceneName.Swipe) {
    void forgetLastSession();
    if (isOnLastDeck) store.dispatch(Actions.dogs.logout.logout());
    return;
  }

  // The swipe screen mounted, and identified, before the dog was loaded.
  if (isOnLastDeck) trackUser();
};
