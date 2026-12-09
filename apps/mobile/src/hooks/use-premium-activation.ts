import { useCallback } from "react";

import { useDispatch } from "react-redux";

import { api } from "@/contexts/trpc-provider";
import { endLikeLimitLiveStatus } from "@/services/live-status";
import { sendError } from "@/services/error-tracking";
import { Actions } from "@/store/reducers";

import type { ActivationResult, ActivationSource } from "./premium-activation";
import { runPremiumActivation } from "./premium-activation";

/**
 * Call `activate` once a purchase or a restore succeeded on the device.
 *
 * It clears the local like limit, asks the server to reconcile the plan with
 * RevenueCat, and polls for a few seconds until the server says PREMIUM, so the
 * next swipe is not refused by a webhook that has not landed yet. It never
 * throws and is safe to fire without awaiting.
 *
 * The result carries `confirmed` and `lagMs` for whoever wants to report
 * "Premium Server Confirmed".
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
      }),
    [dispatch, mutateAsync, utils],
  );

  return { activate };
};
