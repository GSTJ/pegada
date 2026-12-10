import type { ReactElement } from "react";

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { OfferingsErrorBoundary } from "./offerings-error-boundary";

// `Try again` has to do two things: reset the failed query so the next render
// fetches again, and clear the boundary so that render happens. Server
// rendering does not run error boundaries, so the boundary is driven by hand
// and its fallback is rendered to find the real button.
jest.mock<Record<string, unknown>>("react-native", () => {
  const { createElement } = require("react");

  return {
    View: ({ children }: { children?: React.ReactNode }) =>
      createElement("div", null, children),
  };
});

jest.mock<Record<string, unknown>>("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock<Record<string, unknown>>("./styles", () => ({
  styles: new Proxy({}, { get: () => ({}) }),
}));

jest.mock<Record<string, unknown>>("@/components/text", () => {
  const { createElement } = require("react");

  return {
    Text: ({ children }: { children?: React.ReactNode }) =>
      createElement("span", null, children),
  };
});

const mockButtonPress: { current: (() => void) | undefined } = {
  current: undefined,
};

jest.mock<Record<string, unknown>>("@/components/Button", () => {
  const { createElement } = require("react");

  return {
    Button: ({
      children,
      onPress,
      testID,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => {
      mockButtonPress.current = onPress;

      return createElement(
        "button",
        { type: "button", "data-testid": testID },
        children,
      );
    },
  };
});

jest.mock<Record<string, unknown>>("@/services/analytics", () => ({
  analytics: { track: jest.fn() },
}));

jest.mock<Record<string, unknown>>("@/services/error-tracking", () => ({
  sendError: jest.fn(),
}));

jest.mock<Record<string, unknown>>("@/services/payments", () => ({
  OfferingsUnavailableError: class OfferingsUnavailableError extends Error {
    readonly reason: string;

    constructor(reason: string) {
      super(`Offerings unavailable: ${reason}`);
      this.name = "OfferingsUnavailableError";
      this.reason = reason;
    }
  },
}));

import { OfferingsUnavailableError } from "@/services/payments";

const failedBoundary = (onReset: () => void) => {
  const boundary = new OfferingsErrorBoundary({ children: null, onReset });

  boundary.state = OfferingsErrorBoundary.getDerivedStateFromError(
    new OfferingsUnavailableError("timeout"),
  );
  // Not mounted, so there is no React to apply the update. Record it instead.
  const setState = jest.fn();
  boundary.setState = setState;

  return { boundary, setState };
};

describe("OfferingsErrorBoundary", () => {
  it("renders the retry state once the plan list has thrown", () => {
    const { boundary } = failedBoundary(jest.fn());

    const html = renderToStaticMarkup(boundary.render() as ReactElement);

    expect(html).toContain("upgrade-wall-offerings-retry");
    expect(html).toContain("plans.offeringsError.retry");
  });

  it("Try again resets the failed query and clears the boundary so it refetches", () => {
    const onReset = jest.fn();
    const { boundary, setState } = failedBoundary(onReset);

    renderToStaticMarkup(boundary.render() as ReactElement);
    mockButtonPress.current?.();

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(setState).toHaveBeenCalledWith({
      error: undefined,
      hasError: false,
    });
  });

  it("hands the custom fallback the same retry", () => {
    const onReset = jest.fn();
    const { boundary, setState } = failedBoundary(onReset);
    let retry: (() => void) | undefined;

    const withFallback = new OfferingsErrorBoundary({
      children: null,
      onReset,
      renderFallback: ({ onRetry }) => {
        retry = onRetry;

        return null;
      },
    });
    withFallback.state = boundary.state;
    withFallback.setState = setState;

    withFallback.render();
    retry?.();

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(setState).toHaveBeenCalledWith({
      error: undefined,
      hasError: false,
    });
  });

  it("renders its children while nothing has thrown", () => {
    const boundary = new OfferingsErrorBoundary({
      children: "plans",
      onReset: jest.fn(),
    });

    expect(boundary.render()).toBe("plans");
  });
});
