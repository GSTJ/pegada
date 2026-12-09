import { Tabs } from "expo-router";

import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUnistyles } from "react-native-unistyles";

import Likes from "@/assets/images/likes";
import Logo from "@/assets/images/logo";
import Messages from "@/assets/images/messages";
import Profile from "@/assets/images/profile";
import {
  getLikesCount,
  useLikesReceived,
} from "@/views/LikesYou/use-likes-received";

type TabBarIconProps = {
  focused: boolean;
  color: string;
};

// Hoisted out of the layout: an inline `tabBarIcon` is a fresh component type
// on every render, which remounts the icon whenever the tab bar updates.
const SwipeTabIcon = ({ color }: TabBarIconProps) => (
  <Logo colorStopOne={color} colorStopTwo={color} width={34} height={34} />
);

const LikesTabIcon = ({ color }: TabBarIconProps) => (
  <Likes colorStopOne={color} colorStopTwo={color} width={30} height={30} />
);

const MessagesTabIcon = ({ color }: TabBarIconProps) => (
  <Messages colorStopOne={color} colorStopTwo={color} width={34} height={34} />
);

const ProfileTabIcon = ({ color }: TabBarIconProps) => (
  <Profile colorStopOne={color} colorStopTwo={color} width={34} height={34} />
);

const MAX_BADGE = 99;

/**
 * The real number of unanswered likes, or nothing at all. A badge is only ever
 * shown for a count the server confirmed: no placeholder while it loads, and no
 * badge on an error.
 */
const useLikesBadge = () => {
  const { data } = useLikesReceived();
  const count = getLikesCount(data);

  if (count <= 0) return undefined;

  return count > MAX_BADGE ? `${MAX_BADGE}+` : count;
};

const TabsLayout = () => {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const likesBadge = useLikesBadge();

  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: theme.colors.background },
        tabBarInactiveTintColor: theme.colors.text,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarShowLabel: false,
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.colors.background,
          borderTopWidth: 0,
          elevation: 0,
          marginVertical: theme.spacing[3],
          marginBottom: insets.bottom ? theme.spacing[0.5] : theme.spacing[3],
        },
        tabBarBadgeStyle: {
          backgroundColor: theme.colors.primary,
          color: theme.colors.background,
        },
      }}
    >
      <Tabs.Screen
        name="swipe"
        options={{
          tabBarButtonTestID: "tab-swipe",
          tabBarIcon: SwipeTabIcon,
        }}
      />
      <Tabs.Screen
        name="likes-you"
        options={{
          tabBarButtonTestID: "tab-likes-you",
          tabBarAccessibilityLabel: t("likesYou.tabLabel"),
          tabBarBadge: likesBadge,
          tabBarIcon: LikesTabIcon,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          tabBarButtonTestID: "tab-messages",
          tabBarIcon: MessagesTabIcon,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarButtonTestID: "tab-profile",
          tabBarIcon: ProfileTabIcon,
        }}
      />
    </Tabs>
  );
};

export default TabsLayout;
