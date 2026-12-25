import type { InitialRoute } from "@/services/launch-route";

import { useEffect, useRef, useState } from "react";

import { useSegments } from "expo-router";

import { getInitialRouteName } from "@/services/get-initial-route-name";
import { resolveLaunchRoute } from "@/services/launch-route";

// https://docs.expo.dev/router/reference/authentication/
export const useProtectedRoute = (): {
  initialRouteName: InitialRoute | undefined;
} => {
  const segments = useSegments();

  const [initialRouteName, setInitialRouteName] = useState<InitialRoute>();
  const isLaunch = useRef(true);

  const inAuthGroup = segments[0] === "(auth)";

  useEffect(() => {
    // The launch can land before the server has answered, so the person may have
    // moved (a logout, a sign in) by the time it does. That move asks again, and
    // an older answer must not overrule the newer one.
    let isDeciding = true;

    const land = (routeName: InitialRoute) => {
      if (isDeciding) setInitialRouteName(routeName);
      return isDeciding;
    };

    // It is safe to call these without a try/catch because they always end in a
    // valid route name.
    if (isLaunch.current) void resolveLaunchRoute(land);
    else void getInitialRouteName().then(land);

    isLaunch.current = false;

    return () => {
      isDeciding = false;
    };

    // Makes sure the user cannot bypass the authentication flow
    // when entering via a deeplink
  }, [inAuthGroup]);

  return { initialRouteName };
};
