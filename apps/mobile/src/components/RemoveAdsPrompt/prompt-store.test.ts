import {
  getRemoveAdsPromptVisible,
  hideRemoveAdsPrompt,
  REMOVE_ADS_PROMPT_MS,
  showRemoveAdsPrompt,
  subscribeToRemoveAdsPrompt,
} from "./prompt-store";

beforeEach(() => {
  jest.useFakeTimers();
  hideRemoveAdsPrompt();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("the Remove ads prompt", () => {
  it("shows, then hides itself after about five seconds", () => {
    showRemoveAdsPrompt();
    expect(getRemoveAdsPromptVisible()).toBe(true);

    jest.advanceTimersByTime(REMOVE_ADS_PROMPT_MS - 1);
    expect(getRemoveAdsPromptVisible()).toBe(true);

    jest.advanceTimersByTime(1);
    expect(getRemoveAdsPromptVisible()).toBe(false);
  });

  it("restarts the clock when shown again", () => {
    showRemoveAdsPrompt();
    jest.advanceTimersByTime(REMOVE_ADS_PROMPT_MS - 1000);

    showRemoveAdsPrompt();
    jest.advanceTimersByTime(REMOVE_ADS_PROMPT_MS - 1000);

    expect(getRemoveAdsPromptVisible()).toBe(true);
  });

  it("tells subscribers only when visibility changes", () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToRemoveAdsPrompt(listener);

    showRemoveAdsPrompt();
    showRemoveAdsPrompt();
    hideRemoveAdsPrompt();
    hideRemoveAdsPrompt();

    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    showRemoveAdsPrompt();

    expect(listener).toHaveBeenCalledTimes(2);
  });
});
