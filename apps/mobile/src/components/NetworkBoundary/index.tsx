import type { BoundaryFallbackProps } from "magic-observability/expo";

import type { ViewProps } from "react-native";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as React from "react";
import { ActivityIndicator } from "react-native";

import { router, usePathname } from "expo-router";

import NetInfo from "@react-native-community/netinfo";
import {
  QueryErrorResetBoundary,
  useQueryClient,
  useQueryErrorResetBoundary,
} from "@tanstack/react-query";
import { ObservabilityBoundary } from "magic-observability/expo";
import { useTranslation } from "react-i18next";
import { useUnistyles } from "react-native-unistyles";

import { Button } from "@/components/Button";
import { sendError } from "@/services/error-tracking";
import { getInitialRouteName } from "@/services/get-initial-route-name";
import { observability } from "@/services/observability";

import {
  ContainedText,
  Container,
  Content,
  DisconnectedIllustration,
  ErrorIllustration,
  Title,
} from "./styles";

export const OfflineComponent = ({ reset }: { reset: () => void }) => {
  const { t } = useTranslation();

  return (
    <Container>
      <Content>
        <DisconnectedIllustration />
        <Title>{t("networkBoundary.offline.title")}</Title>
        <ContainedText>{t("networkBoundary.offline.message")}</ContainedText>
        <Button onPress={() => reset()}>
          {t("networkBoundary.offline.retry")}
        </Button>
      </Content>
    </Container>
  );
};

export const RequestErrorComponent = ({ reset }: { reset: () => void }) => {
  const { t } = useTranslation();

  return (
    <Container>
      <Content>
        <ErrorIllustration />
        <Title>{t("networkBoundary.requestError.title")}</Title>
        <ContainedText>
          {t("networkBoundary.requestError.message")}
        </ContainedText>
        <Button variant="outline" onPress={() => reset()}>
          {t("networkBoundary.requestError.retry")}
        </Button>
      </Content>
    </Container>
  );
};

export const UnknownErrorComponent = ({
  reset,
  ...props
}: ViewProps & { reset?: () => void }) => {
  const { t } = useTranslation();

  return (
    <Container {...props}>
      <Content>
        <ErrorIllustration />
        <Title>{t("networkBoundary.unknownError.title")}</Title>
        <ContainedText>
          {t("networkBoundary.unknownError.message")}
        </ContainedText>
        {reset ? (
          <Button variant="outline" onPress={() => reset()}>
            {t("networkBoundary.requestError.retry")}
          </Button>
        ) : null}
      </Content>
    </Container>
  );
};

// NetInfo is always disconnected on the first render. Workaround hook
export const useIsOffline = () => {
  const [isInternetReachable, setIsInternetReachable] = useState<boolean>(true);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((info) => {
      if (info.isInternetReachable === null) return;

      setIsInternetReachable(info.isInternetReachable);
    });

    return unsubscribe;
  }, []);

  return !isInternetReachable;
};

type QueryErrorResetBoundaryValue = {
  clearReset: () => void;
  isReset: () => boolean;
  reset: () => void;
};

export type IErrorBoundary = (
  props: QueryErrorResetBoundaryValue,
) => React.ReactNode;

export const DefaultErrorComponent: IErrorBoundary = ({ reset, isReset }) => {
  const offline = useIsOffline();

  if (offline) return <OfflineComponent reset={reset} />;

  const wasReset = isReset();
  if (!wasReset) return <RequestErrorComponent reset={reset} />;

  return <UnknownErrorComponent reset={reset} />;
};

export const DefaultLoadingComponent = () => {
  const { theme } = useUnistyles();
  return (
    <Content>
      <ActivityIndicator color={theme.colors.text} />
    </Content>
  );
};

type NetworkBoundaryProps = {
  children: React.ReactNode;
  suspenseFallback?: React.ReactNode;
  errorFallback?: IErrorBoundary;
};

const ErrorFallbackContext = createContext<IErrorBoundary>(
  DefaultErrorComponent,
);

/**
 * What `ObservabilityBoundary` shows once something threw. It lives up here,
 * and reads the screen's own fallback from context, because one declared during
 * render is a new type every time and would remount the error screen.
 */
const BoundaryFallback = ({
  error,
  reset: clearError,
}: BoundaryFallbackProps) => {
  const ErrorComponent = useContext(ErrorFallbackContext);
  const queryErrors = useQueryErrorResetBoundary();
  const queryClient = useQueryClient();

  // A failed query throws the very error it keeps in the cache, anything else
  // is a bug in the screen. Read once: the cache forgets the query after a few
  // minutes, and people stay offline for longer than that.
  const [isFailedQuery] = useState(() =>
    queryClient
      .getQueryCache()
      .getAll()
      .some((query) => query.state.error === error),
  );

  // Only when the root boundary took the whole navigator down with it.
  const isNavigatorGone = usePathname() === "/";

  // The error is held in two places and both have to let go: the query, so that
  // it may fetch again, and the boundary, so that something renders and asks.
  const reset = useCallback(() => {
    queryErrors.reset();
    clearError();

    if (!isNavigatorGone) return;

    // The navigator comes back at "/", which is just the splash picture, and
    // the launch only moves people on from there once.
    getInitialRouteName()
      .then((routeName) => router.replace(routeName))
      .catch(sendError);
  }, [clearError, isNavigatorGone, queryErrors]);

  // Only on the way back online. Losing the connection is a change too, so
  // retrying on any change would fail, land here again and never stop. A bug in
  // the screen waits for a tap: a connection cannot fix it, only report it again.
  useEffect(() => {
    if (!isFailedQuery) return;

    let wasReachable = true;

    return NetInfo.addEventListener(({ isInternetReachable }) => {
      const isBackOnline = !wasReachable && isInternetReachable;
      // `null` is "still checking", and a request sent then can fail too.
      wasReachable = isInternetReachable ?? false;

      if (isBackOnline) reset();
    });
  }, [isFailedQuery, reset]);

  return <ErrorComponent {...queryErrors} reset={reset} />;
};

type QueryAwareErrorBoundaryProps = Pick<
  NetworkBoundaryProps,
  "children" | "errorFallback"
>;

// `ObservabilityBoundary` rather than posthog-react-native's own: same
// reporting, but it takes the shared client, so a render error here lands as
// the same `$exception` shape as one from `sendError` or the Next app, and
// it still renders the fallback when there is no key.
const QueryAwareErrorBoundary = ({
  children,
  errorFallback = DefaultErrorComponent,
}: QueryAwareErrorBoundaryProps) => (
  <QueryErrorResetBoundary>
    <ErrorFallbackContext.Provider value={errorFallback}>
      <ObservabilityBoundary
        client={observability}
        context={{ boundary: "network" }}
        fallback={BoundaryFallback}
      >
        {children}
      </ObservabilityBoundary>
    </ErrorFallbackContext.Provider>
  </QueryErrorResetBoundary>
);

export const NetworkBoundary = ({
  children,
  suspenseFallback,
  errorFallback,
}: NetworkBoundaryProps) => {
  return (
    <QueryAwareErrorBoundary errorFallback={errorFallback}>
      <Suspense fallback={suspenseFallback ?? <DefaultLoadingComponent />}>
        {children}
      </Suspense>
    </QueryAwareErrorBoundary>
  );
};
