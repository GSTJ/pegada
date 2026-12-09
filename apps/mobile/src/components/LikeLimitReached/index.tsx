import type { LikeLimitReachedProps } from "@/components/LikeLimitReached/use-countdown";

import { useEffect } from "react";
import * as React from "react";
import { View } from "react-native";

import { useRouter } from "expo-router";

import { FREE_DAILY_SWIPE_LIMIT } from "@pegada/shared/constants/constants";
import { useTranslation } from "react-i18next";
import { magicModal, useMagicModal } from "react-native-magic-modal";

import { Description, OkButton, Title } from "@/components/DefaultModal/styles";
import {
  Container,
  styles as likeLimitReachedStyles,
  WaitButton,
} from "@/components/LikeLimitReached/styles";
import {
  useCountdown,
  ZERO_TIME_LEFT,
} from "@/components/LikeLimitReached/use-countdown";
import { CloseIcon, styles as pickerStyles } from "@/components/Picker/styles";
import { Text } from "@/components/text";
import { analytics } from "@/services/analytics";
import { getFreeDailyLikeLimit } from "@/services/free-daily-like-limit";
import { SceneName } from "@/types/scene-name";

import { formatWaitLabel } from "./format-wait";
import { PinnedCloseButton } from "./styles";

const LikeLimitReached: React.FC<LikeLimitReachedProps> = ({
  likeLimit = FREE_DAILY_SWIPE_LIMIT,
  likeLimitResetAt,
}) => {
  const timeLeft = useCountdown(likeLimitResetAt);
  const { t } = useTranslation();
  const router = useRouter();
  const { hide } = useMagicModal();

  useEffect(() => {
    // Hide the modal when the time is up
    if (timeLeft === ZERO_TIME_LEFT) {
      hide();
    }
  }, [hide, timeLeft]);

  return (
    <Container style={likeLimitReachedStyles.container}>
      <View style={likeLimitReachedStyles.header}>
        <Title>{t("likeLimit.title", { count: likeLimit })}</Title>
        <Description>{t("likeLimit.description")}</Description>
      </View>
      <OkButton
        testID="like-limit-premium"
        onPress={() => {
          analytics.track({
            event_type: "Like Limit Action",
            event_properties: { action: "upgrade" },
          });

          // Pushed before the sheet goes away, so the paywall is already on its
          // way when the sheet dismisses instead of a beat after it.
          router.push({
            pathname: SceneName.UpgradeWall,
            params: { trigger: "like_limit" },
          });
          hide();
        }}
      >
        {t("likeLimit.keepSwiping")}
      </OkButton>
      <WaitButton
        testID="like-limit-wait"
        accessibilityRole="button"
        onPress={() => {
          analytics.track({
            event_type: "Like Limit Action",
            event_properties: { action: "dismiss" },
          });
          hide();
        }}
        style={likeLimitReachedStyles.waitButton}
      >
        <Text color="subtitle" fontWeight="medium">
          {t("likeLimit.waitCountdown", {
            time: formatWaitLabel(timeLeft, t),
          })}
        </Text>
      </WaitButton>
      <PinnedCloseButton
        onPress={() => {
          analytics.track({
            event_type: "Like Limit Action",
            event_properties: { action: "dismiss" },
          });
          hide();
        }}
        style={likeLimitReachedStyles.pinnedCloseButton}
      >
        <CloseIcon width={10} height={10} style={pickerStyles.closeIcon} />
      </PinnedCloseButton>
    </Container>
  );
};

export const showLikeLimitReached = (props: LikeLimitReachedProps) => {
  // Resolved once so the number in the copy and the number on the event are
  // the same number, whichever source it came from.
  const likeLimit = props.likeLimit ?? getFreeDailyLikeLimit();

  analytics.track({
    event_type: "Like Limit Reached",
    event_properties: {
      likeLimit,
      likeLimitResetAt: props.likeLimitResetAt,
    },
  });
  return magicModal.show(() => (
    <LikeLimitReached {...props} likeLimit={likeLimit} />
  ));
};
