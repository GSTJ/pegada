import { getTrcpContext } from "@/contexts/trcp-context";
import { store } from "@/store";
import { Actions } from "@/store/reducers";
import { SceneName } from "@/types/scene-name";

import { sendError } from "./error-tracking";
import { getInitialRouteName, trackUser } from "./get-initial-route-name";
import { readLastDeck } from "./last-session";
import { getPendingDogProfile } from "./linking/handlers/pending-dog-profile";

export type InitialRoute = Awaited<ReturnType<typeof getInitialRouteName>>;

const nextTimerTurn = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Where a cold start lands, which can be two answers.
 *
 * Someone the server sent to the swipe screen last time, with cards left over,
 * lands there at once with those cards. The server is asked in parallel, exactly
 * as it always was, and what it says is handed over when it arrives: usually the
 * same screen, which changes nothing, otherwise the screen the person belongs
 * on. Anyone else waits for that answer behind the splash screen.
 *
 * `land` says whether the launch is still the one deciding.
 */
export const resolveLaunchRoute = async (
  land: (routeName: InitialRoute) => boolean,
) => {
  let hasServerAnswer = false;
  let isOnLastDeck = false;

  const openOnLastDeck = async () => {
    // A shared /dog link is used up the moment the app lands on the swipe
    // screen. If the server then sent the person to sign in, the dog would be
    // lost, so these launches wait for the real answer.
    if (getPendingDogProfile()) return;

    // Requests made in the same turn travel, and answer, as one. Waiting for the
    // turn to end keeps the version and session check out of the deck's request,
    // so a slow deck cannot hold back an update wall.
    const [lastDeck] = await Promise.all([readLastDeck(), nextTimerTurn()]);
    if (!lastDeck || hasServerAnswer) return;

    // Same as the deck request does for its own dogs: opening one of these
    // profiles needs no request.
    for (const dog of lastDeck.dogs) {
      getTrcpContext().dog.get.setData({ id: dog.id }, dog);
    }

    store.dispatch(Actions.dogs.list.restore(lastDeck));
    isOnLastDeck = land(SceneName.Swipe);
  };

  const serverRouteName = getInitialRouteName();
  openOnLastDeck().catch(sendError);

  const routeName = await serverRouteName;
  hasServerAnswer = true;

  const isDeciding = land(routeName);
  if (!isOnLastDeck || !isDeciding) return;

  // The swipe screen mounted before the dog was loaded, so it could not say
  // anything about it.
  if (routeName === SceneName.Swipe) trackUser();
  // These cards belong to a session that is over.
  else store.dispatch(Actions.dogs.logout.logout());
};
