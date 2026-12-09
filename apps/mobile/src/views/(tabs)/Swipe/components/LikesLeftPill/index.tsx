import { useRouter } from "expo-router";

import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";

import { Text } from "@/components/text";
import { usePlanStatus } from "@/hooks/use-payments";
import { getRemainingLikes } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";

import { PillPressable, styles } from "./styles";
import { isLikesLeftUrgent, shouldShowLikesLeft } from "./visibility";

/**
 * How many free likes are left, from the point where the wall is close enough
 * to be worth knowing about. A tap goes straight to the paywall: someone
 * watching the number fall is the person it is for.
 *
 * It sits in the screen's column under the location header, so it never covers
 * the card or the distance banner. It takes no space at all while hidden.
 */
export const LikesLeftPill = () => {
  const { t } = useTranslation();
  const router = useRouter();
  const remaining = useSelector(getRemainingLikes);
  // Anything but a confirmed free plan hides it: an unknown plan is not the
  // moment to nudge anyone towards a paywall.
  const isPremium = usePlanStatus() !== "free";

  if (
    !shouldShowLikesLeft({ isPremium, remaining }) ||
    remaining === undefined ||
    remaining === null
  ) {
    return null;
  }

  const urgent = isLikesLeftUrgent(remaining);
  const label = t("likesLeft.count", { count: remaining });

  return (
    <PillPressable
      testID="likes-left-pill"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() =>
        router.push({
          pathname: SceneName.UpgradeWall,
          params: { trigger: "like_limit" },
        })
      }
      style={[styles.wrapper, styles.pill, urgent && styles.pillUrgent]}
    >
      <Text
        fontSize="xs"
        fontWeight={urgent ? "bold" : "semibold"}
        color={urgent ? "white" : "text"}
      >
        {label}
      </Text>
    </PillPressable>
  );
};
