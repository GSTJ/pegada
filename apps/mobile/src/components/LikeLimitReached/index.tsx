import { useRef } from "react";

import { useRouter } from "expo-router";

import { useTranslation } from "react-i18next";
import { magicToast } from "react-native-magic-toast";
import Animated, { SlideInRight, SlideOutRight } from "react-native-reanimated";
import { useUnistyles } from "react-native-unistyles";
import { useDispatch, useSelector } from "react-redux";

import SwipeBackArrow from "@/assets/images/SwipeBackArrow.svg";
import { api } from "@/contexts/trpc-provider";
import { usePlanStatus } from "@/hooks/use-payments";
import { analytics } from "@/services/analytics";
import { Actions } from "@/store/reducers";
import { getLastCardId, getPendingSwipeId } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";

import { GoBack, styles } from "./styles";
import {
  getUndoFailureMessageKey,
  isPremiumRequired,
  isSwipeStanding,
} from "./undo-message";

const SwipeBackButton = () => {
  const dispatch = useDispatch();
  const lastCardId = useSelector(getLastCardId);
  // A swipe still on its way to the server: a rewind sent now would arrive
  // first and find nothing to undo.
  const swipeIsPending = useSelector(getPendingSwipeId) !== undefined;
  const { theme } = useUnistyles();
  const { t } = useTranslation();

  // Set the moment a rewind starts and cleared when it settles. State would
  // only catch a second tap after the next render, and two taps can land in
  // the same frame.
  const inFlight = useRef(false);

  // `unknown` (CustomerInfo still resolving) disables the button, so a free
  // user cannot rewind in the gap before we know they are free.
  const planStatus = usePlanStatus();
  const router = useRouter();

  const openPaywall = () =>
    router.push({
      pathname: SceneName.UpgradeWall,
      params: { trigger: "swipe_back" },
    });

  const undoSwipe = api.swipe.undo.useMutation({
    onSuccess: ({ remainingLikes, undone }, { id }) => {
      if (!undone) {
        // The server had nothing left to undo, so the card stays gone, and
        // there is nothing left for the button to offer.
        dispatch(Actions.dogs.swipe.swipeBackRefused({ id }));
        magicToast.alert(t("swipeBack.unavailable"));
        return;
      }

      // The card was kept in the deck for exactly this; the server has
      // confirmed the swipe is gone, so it can come back. Only if it is still
      // the card that was swiped last.
      dispatch(Actions.dogs.swipe.swipeBack({ id }));

      // The like came back with it.
      if (remainingLikes !== undefined) {
        dispatch(Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes }));
      }
    },
    onError: (error, { id }) => {
      // The server says it is Premium only (the plan lapsed, or the app had not
      // heard yet): that is the paywall's job, not a toast's.
      if (isPremiumRequired(error)) {
        openPaywall();
        return;
      }

      // Too old, or no longer the latest: this swipe is final.
      if (isSwipeStanding(error)) {
        dispatch(Actions.dogs.swipe.swipeBackRefused({ id }));
      }

      magicToast.alert(t(getUndoFailureMessageKey(error)));
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const canGoBack = Boolean(lastCardId);

  if (!canGoBack) return null;

  const handleGoBack = () => {
    if (planStatus === "unknown") return;

    analytics.track({ event_type: "Swipe Back" });

    // Free users can't swipe back
    if (planStatus === "free") return openPaywall();

    if (inFlight.current || swipeIsPending || !lastCardId) return;
    inFlight.current = true;

    // Not put back on screen until the server has taken the swipe back: an
    // undo that only happened on the phone left the like on the books.
    undoSwipe.mutate({ id: lastCardId });
  };

  return (
    <Animated.View
      exiting={SlideOutRight}
      entering={SlideInRight}
      style={styles.container}
    >
      <GoBack
        disabled={
          !canGoBack ||
          planStatus === "unknown" ||
          swipeIsPending ||
          undoSwipe.isPending
        }
        onPress={handleGoBack}
        style={styles.goBack}
      >
        <SwipeBackArrow width={21} height={15} fill={theme.colors.primary} />
      </GoBack>
    </Animated.View>
  );
};

export default SwipeBackButton;
