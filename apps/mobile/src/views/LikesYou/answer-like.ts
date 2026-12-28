import type { LikedDog } from "./use-likes-received";
import type { Swipe } from "@/views/(tabs)/Swipe/components/SwipeHandler/hooks/use-swipe-gesture";

import { useState } from "react";
import { Alert } from "react-native";

import { router } from "expo-router";

import { LikeLimitReachedError } from "@pegada/shared/errors/errors";
import { useTranslation } from "react-i18next";

import { showLikeLimitReached } from "@/components/LikeLimitReached";
import { getTrcpContext } from "@/contexts/trcp-context";
import { sendError } from "@/services/error-tracking";
import { getError } from "@/services/get-error";
import { store } from "@/store";
import { Actions } from "@/store/reducers";
import { SceneName } from "@/types/scene-name";

import {
  LIKES_COUNT_INPUT,
  LIKES_INPUT,
  removeDogFromCount,
  removeDogFromLikes,
} from "./use-likes-received";

/**
 * Answer a like from the Likes tab or from a profile opened out of it.
 *
 * This goes straight to `swipe.swipe` rather than through the deck's saga on
 * purpose: the saga keeps the deck's own bookkeeping (the card on top, the
 * "go back" target), and a dog that is not in the deck would corrupt it. The
 * server is still the one place that matches, notifies and enforces limits.
 *
 * `onAnswered` is how a caller leaves its own screen. It runs after the answer
 * is recorded and before the new-match screen is shown, so a profile closes
 * first and the match lands on top of what is underneath it, instead of the
 * profile closing on top of the match.
 *
 * Says how it went, so a caller can stay put when it did not work.
 */
export const answerLike = async (
  dog: Pick<LikedDog, "id">,
  swipeType: Swipe,
  { onAnswered }: { onAnswered?: () => void } = {},
): Promise<"answered" | "failed" | "limit"> => {
  const context = getTrcpContext();

  try {
    const response = await context.client.swipe.swipe.mutate({
      id: dog.id,
      swipeType,
    });

    // Answered, so it is no longer waiting on us. Do this before anything that
    // can navigate away, so the list is already right when it comes back.
    context.likes.received.setInfiniteData(LIKES_INPUT, (data) =>
      removeDogFromLikes(data, dog.id),
    );
    context.likes.count.setData(LIKES_COUNT_INPUT, removeDogFromCount);
    void context.likes.received.invalidate();
    void context.likes.count.invalidate();

    // The deck may still hold this dog's card. Left there, a later pass on it
    // would take the like back from the server, so drop it now.
    store.dispatch(Actions.dogs.swipe.removeCard({ id: dog.id }));

    onAnswered?.();

    if (response.match) {
      void context.match.getAll.invalidate();
      router.push({
        pathname: SceneName.NewMatch,
        params: { matchDogId: dog.id, matchId: response.match.id },
      });
    }

    return "answered";
  } catch (error) {
    // A plan that lapsed since the list loaded can still hit the free limit.
    const limit = getError(error, LikeLimitReachedError);
    if (limit) {
      showLikeLimitReached({
        likeLimit: limit.likeLimit,
        likeLimitResetAt: limit.likeLimitResetAt,
      });
      return "limit";
    }

    sendError(error);
    return "failed";
  }
};

/** What a profile opened from the Likes tab does once the answer is recorded. */
export const leaveProfile = () => router.back();

/**
 * `answerLike` with the two things every caller needs around it: which dog is
 * in flight (so a second tap cannot answer twice) and the error dialog.
 */
export const useAnswerLike = () => {
  const { t } = useTranslation();
  const [pendingId, setPendingId] = useState<string | undefined>();

  const answer = async (
    dog: Pick<LikedDog, "id">,
    swipeType: Swipe,
    options?: { onAnswered?: () => void },
  ) => {
    if (pendingId) return false;

    setPendingId(dog.id);
    const result = await answerLike(dog, swipeType, options);
    setPendingId(undefined);

    if (result === "failed") {
      Alert.alert(
        t("dogProfile.somethingWrong"),
        t("dogProfile.tryAgainLater"),
      );
    }

    return result === "answered";
  };

  return { answer, pendingId };
};
