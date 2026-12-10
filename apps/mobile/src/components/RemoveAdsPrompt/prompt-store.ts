/** How long the link stays up after an ad closes. */
export const REMOVE_ADS_PROMPT_MS = 5_000;

type Listener = () => void;

const listeners = new Set<Listener>();

let visible = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const emit = () => {
  for (const listener of listeners) listener();
};

export const hideRemoveAdsPrompt = () => {
  clearTimeout(timer);
  timer = undefined;

  if (!visible) return;

  visible = false;
  emit();
};

/**
 * The ad closes on NewMatch and the screen pops straight to the deck, so the
 * link that follows lives on the deck. This is the one bit of state they share.
 * Showing it again before it expires restarts the clock.
 */
export const showRemoveAdsPrompt = () => {
  clearTimeout(timer);
  timer = setTimeout(hideRemoveAdsPrompt, REMOVE_ADS_PROMPT_MS);

  if (visible) return;

  visible = true;
  emit();
};

export const subscribeToRemoveAdsPrompt = (listener: Listener) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const getRemoveAdsPromptVisible = () => visible;
