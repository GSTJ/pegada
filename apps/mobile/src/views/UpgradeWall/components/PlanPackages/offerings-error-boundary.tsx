import type { OfferingsFailureReason } from "@pegada/shared/analytics/events";

import type { ErrorInfo, ReactNode } from "react";

import { useEffect } from "react";
import * as React from "react";
import { View } from "react-native";

import { useTranslation } from "react-i18next";

import { Button } from "@/components/Button";
import { Text } from "@/components/text";
import { analytics } from "@/services/analytics";
import { sendError } from "@/services/error-tracking";
import { OfferingsUnavailableError } from "@/services/payments";

import { styles } from "./styles";

type OfferingsErrorFallbackProps = {
  onRetry: () => void;
  reason: OfferingsFailureReason;
};

/** Anything that is not a typed offerings failure counts as a plain `error`. */
export const getOfferingsFailureReason = (
  error: unknown,
): OfferingsFailureReason =>
  error instanceof OfferingsUnavailableError ? error.reason : "error";

export const OfferingsErrorFallback: React.FC<OfferingsErrorFallbackProps> = ({
  onRetry,
  reason,
}) => {
  const { t } = useTranslation();

  useEffect(() => {
    analytics.track({
      event_type: "Offerings Failed",
      event_properties: { reason },
    });
  }, [reason]);

  return (
    <View testID="upgrade-wall-offerings-error" style={styles.errorContainer}>
      <Text fontSize="md" fontWeight="bold" style={styles.errorText}>
        {t("plans.offeringsError.title")}
      </Text>
      <Text color="subtitle" fontSize="sm" style={styles.errorText}>
        {t("plans.offeringsError.description")}
      </Text>
      <Button
        testID="upgrade-wall-offerings-retry"
        variant="outline"
        onPress={onRetry}
      >
        {t("plans.offeringsError.retry")}
      </Button>
    </View>
  );
};

type OfferingsErrorBoundaryProps = {
  children: ReactNode;
  /** Clears the failed query so the next render fetches again. */
  onReset: () => void;
  renderFallback?: (props: {
    error: unknown;
    onRetry: () => void;
  }) => ReactNode;
};

type OfferingsErrorBoundaryState = { error: unknown; hasError: boolean };

/**
 * Local boundary for the plan list. `useOfferings` is a suspense query, so a
 * failed fetch is thrown at render time; catching it here keeps the paywall
 * (and its close button) on screen instead of handing the whole screen to the
 * app's error boundary.
 */
export class OfferingsErrorBoundary extends React.Component<
  OfferingsErrorBoundaryProps,
  OfferingsErrorBoundaryState
> {
  state: OfferingsErrorBoundaryState = { error: undefined, hasError: false };

  static getDerivedStateFromError(error: unknown): OfferingsErrorBoundaryState {
    return { error, hasError: true };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo) {
    // A failed fetch was already reported by `getOfferings`. Anything else
    // that threw while rendering the list (a bad package, say) was not.
    if (!(error instanceof OfferingsUnavailableError)) sendError(error);
  }

  private readonly retry = () => {
    this.props.onReset();
    this.setState({ error: undefined, hasError: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const { renderFallback } = this.props;

    return renderFallback ? (
      renderFallback({ error: this.state.error, onRetry: this.retry })
    ) : (
      <OfferingsErrorFallback
        onRetry={this.retry}
        reason={getOfferingsFailureReason(this.state.error)}
      />
    );
  }
}
