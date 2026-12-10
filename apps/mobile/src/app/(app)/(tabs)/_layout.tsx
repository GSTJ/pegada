import { Platform } from "react-native";

import { NativeTabs } from "expo-router/unstable-native-tabs";

import Color from "color";
import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import { useLikesCount } from "@/views/LikesYou/use-likes-received";

/**
 * Template images: the system tints them, so selection and dark mode come
 * from the tab bar itself. They are the brand glyphs exported on one 28pt
 * canvas, each sized to the same ink area rather than the same box, so the
 * solid heart doesn't read bigger than the paw (which is mostly gaps) or
 * smaller than the two speech bubbles.
 */
const ICONS = {
  swipe: require("@/assets/images/tabs/tab-logo.png"),
  likes: require("@/assets/images/tabs/tab-likes.png"),
  messages: require("@/assets/images/tabs/tab-messages.png"),
  profile: require("@/assets/images/tabs/tab-profile.png"),
};

const MAX_BADGE = 99;

/**
 * The real number of unanswered likes, or nothing at all. A badge is only ever
 * shown for a count the server confirmed: no placeholder while it loads, and no
 * badge on an error.
 */
const formatBadge = (count: number) => {
  if (!count) return null;
  if (count > MAX_BADGE) return `${MAX_BADGE}+`;
  return String(count);
};

const useLikesBadge = () => {
  const { data } = useLikesCount();
  const count = data?.count ?? 0;

  return { count, badge: formatBadge(count) };
};

/** The system's own tab label size; the face is ours. */
const LABEL_SIZE = 10;

/**
 * iOS: every screen pads itself with `useTabBarInset` instead of relying on
 * the automatic inset, which only reaches a scroll view that is the first
 * child all the way down. Most of these screens have a header or a
 * background layer first, so it would silently skip them.
 *
 * Android keeps the automatic bottom safe area: the bottom navigation sits
 * below the content there, not over it.
 */
const MANUAL_INSETS = Platform.OS === "ios";

const TabsLayout = () => {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  const likes = useLikesBadge();
  const labelStyle = {
    fontFamily: theme.typography.fontFamily.semibold,
    fontSize: LABEL_SIZE,
  };

  return (
    <NativeTabs
      tintColor={theme.colors.primary}
      badgeBackgroundColor={theme.colors.primary}
      // iOS 18 and older: keep the bar's material on even when the content
      // is scrolled to the edge, since the screens manage their own insets.
      disableTransparentOnScrollEdge
      labelStyle={labelStyle}
      // Android only (iOS ignores these): our surface and ink instead of the
      // Material dynamic colors, which would tint the bar with the wallpaper.
      backgroundColor={
        Platform.OS === "android" ? theme.colors.background : undefined
      }
      iconColor={Platform.OS === "android" ? theme.colors.text : undefined}
      indicatorColor={new Color(theme.colors.primary).alpha(0.14).string()}
      rippleColor={new Color(theme.colors.primary).alpha(0.14).string()}
      badgeTextColor={theme.colors.white}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger
        name="swipe"
        disableAutomaticContentInsets={MANUAL_INSETS}
        unstable_nativeProps={{ tabBarItemTestID: "tab-swipe" }}
      >
        <NativeTabs.Trigger.Icon src={ICONS.swipe} renderingMode="template" />
        <NativeTabs.Trigger.Label>
          {t("tabs.discover")}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="likes-you"
        disableAutomaticContentInsets={MANUAL_INSETS}
        unstable_nativeProps={{
          tabBarItemTestID: "tab-likes-you",
          // The badge is drawn, not read, so the count goes in the label.
          tabBarItemAccessibilityLabel:
            likes.count > 0
              ? t("likesYou.tabLabelWithCount", { count: likes.count })
              : t("likesYou.tabLabel"),
        }}
      >
        <NativeTabs.Trigger.Icon src={ICONS.likes} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("tabs.likes")}</NativeTabs.Trigger.Label>
        {likes.badge ? (
          <NativeTabs.Trigger.Badge>{likes.badge}</NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="messages"
        disableAutomaticContentInsets={MANUAL_INSETS}
        unstable_nativeProps={{ tabBarItemTestID: "tab-messages" }}
      >
        <NativeTabs.Trigger.Icon
          src={ICONS.messages}
          renderingMode="template"
        />
        <NativeTabs.Trigger.Label>
          {t("tabs.messages")}
        </NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="profile"
        disableAutomaticContentInsets={MANUAL_INSETS}
        unstable_nativeProps={{ tabBarItemTestID: "tab-profile" }}
      >
        <NativeTabs.Trigger.Icon src={ICONS.profile} renderingMode="template" />
        <NativeTabs.Trigger.Label>{t("tabs.profile")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
};

export default TabsLayout;
