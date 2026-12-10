import type { LikeLimitReachedProps } from "@/components/LikeLimitReached/use-countdown";

import { useEffect } from "react";
import * as React from "react";
import { View } from "react-native";

import { useRouter } from "expo-router";

import { FREE_DAILY_SWIPE_LIMIT } from "@pegada/shared/constants/constants";
import { Trans, useTranslation } from "react-i18next";
import { magicModal, useMagicModal } from "react-native-magic-modal";

import { Description, OkButton, Title } from "@/components/DefaultModal/styles";
import {
  Container,
  styles as likeLimitReachedStyles,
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
        <Title>{t("likeLimit.dailyLikeLimit")}</Title>
        <Description>
          <Trans
            i18nKey="likeLimit.description"
            components={{
              b: <Text key="b" fontWeight="semibold" />,
            }}
            values={{ count: likeLimit }}
          />
        </Description>
      </View>
      <View style={likeLimitReachedStyles.countdownContainer}>
        <Text fontSize="xxl" fontWeight="bold">
          {t("likeLimit.timeHours", { time: timeLeft })}
        </Text>
        <Text>{t("likeLimit.remaining")}</Text>
      </View>
      <OkButton
        onPress={() => {
          analytics.track({
            event_type: "Like Limit Action",
            event_properties: { action: "upgrade" },
          });
          hide();

          // Need to wait a bit to avoid the modal transition
          setTimeout(() => {
            router.push({
              pathname: SceneName.UpgradeWall,
              params: { trigger: "like_limit" },
            });
          }, 150);
        }}
      >
        {t("likeLimit.getPremium")}
      </OkButton>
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
