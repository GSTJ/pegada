import type { InitialRoute } from "@/services/launch-route";

import { useEffect, useRef, useState } from "react";

import { useSegments } from "expo-router";

import { resolveRoute } from "@/services/launch-route";

// https://docs.expo.dev/router/reference/authentication/
export const useProtectedRoute = (): {
  initialRouteName: InitialRoute | undefined;
} => {
  const segments = useSegments();

  const [initialRouteName, setInitialRouteName] = useState<InitialRoute>();
  const isLaunch = useRef(true);

  const inAuthGroup = segments[0] === "(auth)";

  useEffect(() => {
    // The person can log out or in before the launch has its answer. That asks
    // again, and the older answer must not overrule the newer one.
    let isCurrent = true;

    const land = (routeName: InitialRoute) => {
      if (isCurrent) setInitialRouteName(routeName);
      return isCurrent;
    };

    // It is safe to call this without a try/catch because the
    // `resolveRoute` function will always end in a valid route name.
    void resolveRoute(land, { isLaunch: isLaunch.current });
    isLaunch.current = false;

    return () => {
      isCurrent = false;
    };

    // Makes sure the user cannot bypass the authentication flow
    // when entering via a deeplink
  }, [inAuthGroup]);

  return { initialRouteName };
};
