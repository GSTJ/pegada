import { useCallback, useEffect } from "react";
import * as React from "react";
import { AppState } from "react-native";

import { useFocusEffect } from "expo-router";

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDispatch, useSelector } from "react-redux";

import { MatchActionBar } from "@/components/MatchActionBar";
import { RemoveAdsPrompt } from "@/components/RemoveAdsPrompt";
import { useTabBarInset } from "@/hooks/use-tab-bar-inset";
import { gatherAdConsent } from "@/services/advertisement/consent";
import { sendError } from "@/services/error-tracking";
import { trackUser } from "@/services/get-initial-route-name";
import {
  getPushNotificationToken,
  NotificationTokenError,
  setPushNotificationToken,
} from "@/services/get-push-notification-token";
import { processLinks } from "@/services/linking";
import { Actions } from "@/store/reducers/dogs";
import { getCards, getCurrentCardId } from "@/store/selectors";

import { ChangeLocation } from "./components/change-location";
import { DistanceBanner } from "./components/DistanceBanner";
import { useLikesLeftBadge } from "./components/LikesLeftBadge";
import SwipeBackButton from "./components/SwipeBackButton";
import SwipeHandler, { swipeHandlerRef } from "./components/SwipeHandler";
import { Swipe } from "./components/SwipeHandler/hooks/use-swipe-gesture";
import SwipeRequestFeedback from "./components/SwipeRequestFeedback";
import { Container, styles } from "./styles";

export const useCustomTopInset = () => {
  const insets = useSafeAreaInsets();
  return Math.max(40, insets.top + 5);
};

const MatchActionBarWrapper = () => {
  const currentCard = useSelector(getCurrentCardId);
  const likesLeft = useLikesLeftBadge();

  if (!currentCard) return null;

  return (
    <MatchActionBar
      onNope={() => swipeHandlerRef.current?.gotoDirection(Swipe.Dislike)}
      onYep={() => swipeHandlerRef.current?.gotoDirection(Swipe.Like)}
      onMaybe={() => swipeHandlerRef.current?.gotoDirection(Swipe.Maybe)}
      likeBadge={likesLeft}
      animated
    />
  );
};

/**
 * Puts the card's bottom edge 20pt above the floating tab bar's glass, the
 * same air it had above the old bar's icons. The bar's inset already reaches
 * ~6pt above the glass, hence 14 rather than 20.
 */
const DECK_TAB_BAR_GAP = 14;

/** For performance reasons, we only render the first 4 cards */
const MAX_TO_RENDER = 4;

const Matches = () => {
  const topInset = useCustomTopInset();
  const tabBarInset = useTabBarInset();
  const deckBottom = tabBarInset ? tabBarInset + DECK_TAB_BAR_GAP : 0;
  const dispatch = useDispatch();
  const cards = useSelector(getCards);
  // The card that was just swiped stays in the list so it can be swiped back,
  // so the deck runs out when there is no card left to act on rather than when
  // the list empties.
  const currentCardId = useSelector(getCurrentCardId);

  useEffect(() => {
    trackUser();
    const processLinksSubscription = processLinks();

    getPushNotificationToken()
      .then(async (token) => {
        if (!token) return;
        await setPushNotificationToken(token);
      })
      .catch((error) => {
        if (error.message === NotificationTokenError.Denied) return; // We don't need to send this error
        sendError(error);
      });

    dispatch(Actions.list.refetch());
    // After the refetch, which keeps the count rather than resetting it, so
    // the like button count is right on first paint.
    dispatch(Actions.swipe.loadRemainingLikes());

    // The allowance is a rolling 24 hours: likes fall out of it while the app
    // sits in the background, so what the count last said is stale by the time
    // the person comes back.
    const appStateSubscription = AppState.addEventListener(
      "change",
      (state) => {
        if (state === "active") dispatch(Actions.swipe.loadRemainingLikes());
      },
    );

    // The UMP form belongs here, on the deck, and not on the match
    // celebration. Once per session: later calls share the first answer.
    gatherAdConsent().catch(sendError);

    return () => {
      processLinksSubscription.remove();
      appStateSubscription.remove();
    };
  }, [dispatch]);

  // Closing a match screen lands here, which is when the next one can show.
  useFocusEffect(
    useCallback(() => {
      dispatch(Actions.swipe.deckFocused());
    }, [dispatch]),
  );

  return (
    <Container
      testID="swipe-screen"
      // A margin, not a padding: the action bar and the remove-ads pill are
      // absolutely positioned against this box, and padding wouldn't move
      // them. The deck ends a fixed gap above the floating tab bar.
      style={[
        styles.container,
        {
          paddingTop: topInset,
          marginBottom: deckBottom,
        },
      ]}
      edges={["left", "right"]}
    >
      <ChangeLocation />
      <DistanceBanner top={topInset} />
      <Container style={styles.container} edges={["left", "right"]}>
        <SwipeBackButton />
        <SwipeRequestFeedback deckIsEmpty={!currentCardId} />
        {cards
          .map((card) => <SwipeHandler key={card.id} card={card} />)
          .slice(0, MAX_TO_RENDER)
          .reverse()}
      </Container>
      <MatchActionBarWrapper />
      <RemoveAdsPrompt />
    </Container>
  );
};

export default Matches;
