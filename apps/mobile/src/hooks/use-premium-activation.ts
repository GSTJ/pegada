import type { ActivationResult, ActivationSource } from "./premium-activation";

import { useCallback } from "react";

import { ANALYTICS_EVENTS } from "@pegada/shared/analytics/events";
import { useDispatch } from "react-redux";

import { api } from "@/contexts/trpc-provider";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { endLikeLimitLiveStatus } from "@/services/live-status";
import { Actions } from "@/store/reducers";

import { runPremiumActivation } from "./premium-activation";

/**
 * Call `activate` once a purchase or a restore succeeded on the device.
 *
 * It clears the local like limit, asks the server to reconcile the plan with
 * RevenueCat, and polls for a few seconds until the server says PREMIUM, so the
 * next swipe is not refused by a webhook that has not landed yet. It never
 * throws and is safe to fire without awaiting.
 *
 * Fires `Premium Server Confirmed` with the lag and the source once the server
 * agrees, and nothing when it never does.
 */
export const usePremiumActivation = () => {
  const dispatch = useDispatch();
  const utils = api.useUtils();
  const { mutateAsync } = api.payment.syncFromRevenueCat.useMutation();

  const activate = useCallback(
    (source: ActivationSource): Promise<ActivationResult> =>
      runPremiumActivation(source, {
        sync: () => mutateAsync(),
        clearLikeLimit: () => dispatch(Actions.dogs.swipe.clearLikeLimit()),
        endLikeLimitLiveStatus,
        refreshMyDog: () => utils.myDog.get.invalidate(),
        refreshAfterConfirmed: () => {
          dispatch(Actions.dogs.list.refetch());
        },
        reportError: sendError,
        trackConfirmed: (properties) => {
          analytics.track({
            event_type: ANALYTICS_EVENTS.PREMIUM_SERVER_CONFIRMED,
            event_properties: properties,
          });
        },
      }),
    [dispatch, mutateAsync, utils],
  );

  return { activate };
};
