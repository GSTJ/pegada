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
  const isSplashUp = useRef(true);
  const pathname = usePathname();

  useEffect(() => {
    if (!routeName || !isReady) return;

    const isBusy = landedOn.current === SceneName.Swipe && router.canDismiss();

    if (landedOn.current !== routeName && !isBusy) {
      landedOn.current = routeName;

      // The deck request may have moved them already. Replacing a form with
      // itself would empty it.
      if (pathname !== routeName) {
        router.replace(routeName);
        // The path changes once that screen has rendered, and this runs again.
        // Lifting the splash any sooner shows an empty screen until then.
        return;
      }
    }

    if (!isSplashUp.current) return;
    isSplashUp.current = false;
    SplashScreen.hideAsync()?.catch(sendError);
  }, [routeName, isReady, pathname]);
};
