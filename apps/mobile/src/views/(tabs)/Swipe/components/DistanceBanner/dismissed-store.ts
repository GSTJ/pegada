import { useSyncExternalStore } from "react";

/**
 * Whether the banner was closed, kept outside the component because the
 * card's own distance chip has to know too: it steps aside while the banner is
 * up and comes back when the banner is dismissed. Lives for the session, which
 * is as long as the banner promises to stay away.
 */
let dismissed = false;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => dismissed;

export const dismissDistanceBanner = () => {
  if (dismissed) return;

  dismissed = true;
  for (const listener of listeners) listener();
};

export const useDistanceBannerDismissed = () =>
  useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
