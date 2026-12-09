import { useRef } from "react";

import { useRouter } from "expo-router";

import { useTranslation } from "react-i18next";
import { magicToast } from "react-native-magic-toast";
import Animated, { SlideInRight, SlideOutRight } from "react-native-reanimated";
import { useUnistyles } from "react-native-unistyles";
import { useDispatch, useSelector } from "react-redux";

import SwipeBackArrow from "@/assets/images/SwipeBackArrow.svg";
import { api } from "@/contexts/trpc-provider";
import { useUnsafeIsPremium } from "@/hooks/use-payments";
import { analytics } from "@/services/analytics";
import { Actions } from "@/store/reducers";
import { getLastCardId } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";

import { GoBack, styles } from "./styles";
import { getUndoFailureMessageKey } from "./undo-message";

const SwipeBackButton = () => {
  const dispatch = useDispatch();
  const lastCardId = useSelector(getLastCardId);
  const { theme } = useUnistyles();
  const { t } = useTranslation();

  // Set the moment a rewind starts and cleared when it settles. State would
  // only catch a second tap after the next render, and two taps can land in
  // the same frame.
  const inFlight = useRef(false);

  const undoSwipe = api.swipe.undo.useMutation({
    onSuccess: ({ remainingLikes, undone }) => {
      if (!undone) {
        // The server had nothing left to undo, so the card stays gone.
        magicToast.alert(t("swipeBack.unavailable"));
        return;
      }

      // The card was kept in the deck for exactly this; the server has
      // confirmed the swipe is gone, so it can come back.
      dispatch(Actions.dogs.swipe.swipeBack());

      // The like came back with it.
      if (remainingLikes !== undefined) {
        dispatch(Actions.dogs.swipe.remainingLikesUpdated({ remainingLikes }));
      }
    },
    onError: (error) => {
      magicToast.alert(t(getUndoFailureMessageKey(error)));
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  const isPremium = useUnsafeIsPremium();
  const router = useRouter();

  const canGoBack = Boolean(lastCardId);

  if (!canGoBack) return null;

  const handleGoBack = () => {
    analytics.track({ event_type: "Swipe Back" });

    // Free users can't swipe back
    if (!isPremium) {
      return router.push({
        pathname: SceneName.UpgradeWall,
        params: { trigger: "swipe_back" },
      });
    }

    if (inFlight.current || !lastCardId) return;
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
        disabled={!canGoBack || undoSwipe.isPending}
        onPress={handleGoBack}
        style={styles.goBack}
      >
        <SwipeBackArrow width={21} height={15} fill={theme.colors.primary} />
      </GoBack>
    </Animated.View>
  );
};

export default SwipeBackButton;
