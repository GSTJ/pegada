import type { InitialRoute } from "@/services/launch-route";

import { useEffect, useRef } from "react";

import { router, SplashScreen, usePathname } from "expo-router";

import { sendError } from "@/services/error-tracking";
import { SceneName } from "@/types/scene-name";

/**
 * Takes the person to where `useProtectedRoute` says they belong, once per
 * answer.
 *
 * The server's answer can come after the app has opened on the last session's
 * cards. If a chat, a form or the paywall is open by then, the move waits until
 * it is closed, so nothing typed or being paid for is lost.
 */
export const useLanding = (
  routeName: InitialRoute | undefined,
  isReady: boolean,
) => {
  const landedOn = useRef<InitialRoute>(undefined);
  const pathname = usePathname();

  useEffect(() => {
    if (!routeName || !isReady || landedOn.current === routeName) return;
    if (landedOn.current === SceneName.Swipe && router.canDismiss()) return;

    landedOn.current = routeName;
    SplashScreen.hideAsync()?.catch(sendError);

    // The deck request may have moved them already. Replacing a form with
    // itself would empty it.
    if (pathname !== routeName) router.replace(routeName);
  }, [routeName, isReady, pathname]);
};
