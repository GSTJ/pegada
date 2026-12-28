import type { RootReducer } from "@/store/reducers";

import { useEffect, useRef } from "react";
import { View } from "react-native";

import { router } from "expo-router";

import { useTranslation } from "react-i18next";
import { magicToast } from "react-native-magic-toast";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useDispatch, useSelector } from "react-redux";

import { Button } from "@/components/Button";
import { showDogShareOptions } from "@/components/DogShareOptions";
import { pickByGender } from "@/components/DogShareOptions/story/gender";
import {
  OfflineComponent,
  RequestErrorComponent,
  useIsOffline,
} from "@/components/NetworkBoundary";
import { Container, Content } from "@/components/NetworkBoundary/styles";
import {
  trackSharePromptTapped,
  useSharePromptShown,
} from "@/components/SharePromptCard/tracking";
import { api } from "@/contexts/trpc-provider";
import { analytics } from "@/services/analytics";
import { Actions } from "@/store/reducers";
import { getActiveCards, getDeckMeta } from "@/store/selectors";
import { SceneName } from "@/types/scene-name";

import {
  formatBannerDistance,
  getDeviceDistanceUnit,
} from "../DistanceBanner/distance-unit";
import { getEmptyDescription, getEmptyTitle } from "./empty-state-copy";
import {
  Description,
  EmptyAnimation,
  LinkLabel,
  LinkPressable,
  LogoLoading,
  Title,
  styles,
} from "./styles";
import { getWidenedRadiusKm, hasAttributePreferences } from "./widen-radius";

/**
 * The empty deck is one of the two places the app asks people to share their
 * own dog, and it reuses the share prompt's own funnel rather than opening a
 * second one: `Share Prompt Shown` / `Share Prompt Tapped` with this
 * placement, straight through to the share sheet's `source`.
 */
const SHARE_PLACEMENT = "empty_deck";

/** The radius `supply.within25km` is counted in, always kilometers. */
const SUPPLY_RADIUS_KM = 25;

export const EmptyComponent = () => {
  return (
    <Container>
      <Content>
        <EmptyAnimation
          style={styles.emptyAnimation}
          autoPlay
          source={require("@/assets/animations/empty.json")}
        />
      </Content>
    </Container>
  );
};

/**
 * The screen's only action. It is the same ask as `SharePromptCard`, without
 * the card: a grey panel with its own title and subtitle around a button was
 * a second heading competing with the screen's own, and the screen now has
 * one thing to say.
 *
 * Only the share funnel's two events fire here. An `Empty Deck Action Tapped`
 * alongside them would count the same tap twice.
 */
const ShareOwnDogButton = () => {
  const { t } = useTranslation();

  // Not `useSuspenseQuery`: the empty state is what someone is already
  // looking at, so it must not go blank while the dog loads.
  const { data: dog } = api.myDog.get.useQuery(undefined, {
    refetchOnMount: false,
  });

  useSharePromptShown(SHARE_PLACEMENT, dog?.id);

  // The label names the dog, so there is nothing to render before it arrives.
  // The query is warm by the time anyone swipes to the end of a deck.
  if (!dog) return null;

  // A two-word name in a button label is the owner's, not the dog's.
  const [firstName] = dog.name.split(" ");

  return (
    <Button
      testID="empty-deck-share"
      onPress={() => {
        trackSharePromptTapped(SHARE_PLACEMENT, dog.id);
        void showDogShareOptions(dog, SHARE_PLACEMENT);
      }}
    >
      {t(
        pickByGender(
          dog.gender,
          "swipeRequestFeedback.shareButtonMale",
          "swipeRequestFeedback.shareButtonFemale",
        ),
        { name: firstName },
      )}
    </Button>
  );
};

/**
 * The way out when filters are what is holding the deck back: widen the
 * distance one step on the server's own ladder and look again. It writes the
 * same preference the Preferences screen does, so nothing about it is a
 * special case.
 */
const WidenRadiusButton = ({
  km,
  secondary = false,
}: {
  km: number;
  /** Next to another primary action, so it steps back to an outline. */
  secondary?: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch();
  const utils = api.useUtils();

  const update = api.myDog.update.useMutation({
    onSuccess: (dog) => {
      utils.myDog.get.setData(undefined, dog);
      dispatch(Actions.dogs.list.refetch());
    },
    onError: () => {
      magicToast.alert(t("common.somethingWrong"));
    },
  });

  return (
    <Button
      testID="empty-deck-widen"
      variant={secondary ? "outline" : undefined}
      loading={update.isPending}
      onPress={() => {
        analytics.track({
          event_type: "Empty Deck Action Tapped",
          event_properties: { action: "widen_radius" },
        });
        update.mutate({ preferredMaxDistance: km });
      }}
    >
      {t("swipeRequestFeedback.widenButton", {
        distance: formatBannerDistance(km, { locale: i18n.language }),
      })}
    </Button>
  );
};

/**
 * The way out when breed, size, age or color is what is holding the deck back.
 * The server already widens the distance on its own before it gives up, so the
 * only thing left to change is the filters, and this goes straight to them.
 */
const LoosenFiltersButton = () => {
  const { t } = useTranslation();

  return (
    <Button
      testID="empty-deck-loosen"
      onPress={() => {
        analytics.track({
          event_type: "Empty Deck Action Tapped",
          event_properties: { action: "loosen_filters" },
        });
        router.push(SceneName.Preferences);
      }}
    >
      {t("swipeRequestFeedback.filtersButton")}
    </Button>
  );
};

/**
 * Asks to be told when a new dog shows up nearby. The server keeps the first
 * request and the re-engagement job reads it, so the answer lives on the user
 * and survives a reinstall; the button only mirrors it.
 */
const NotifyMeButton = () => {
  const { t } = useTranslation();
  const utils = api.useUtils();

  const me = api.user.me.useQuery(undefined, { refetchOnMount: false });
  const requestAlert = api.user.requestNewDogsAlert.useMutation({
    onSuccess: () => {
      utils.user.me.setData(undefined, { newDogsAlertRequestedAt: new Date() });
    },
    onError: () => {
      magicToast.alert(t("common.somethingWrong"));
    },
  });

  const requested =
    Boolean(me.data?.newDogsAlertRequestedAt) || requestAlert.isSuccess;

  return (
    <Button
      testID="empty-deck-notify"
      variant="outline"
      // Until the saved answer is in, a tap could ask again for something that
      // was already asked on another device.
      disabled={requested || requestAlert.isPending || me.isPending}
      onPress={() => {
        analytics.track({
          event_type: "Empty Deck Action Tapped",
          event_properties: { action: "notify_me" },
        });
        requestAlert.mutate();
      }}
    >
      {requested
        ? t("swipeRequestFeedback.notifyDone")
        : t("swipeRequestFeedback.notifyButton")}
    </Button>
  );
};

const PreferencesLink = () => {
  const { t } = useTranslation();

  return (
    <LinkPressable
      testID="empty-deck-preferences"
      accessible
      accessibilityRole="button"
      style={styles.preferencesLink}
      onPress={() => {
        analytics.track({
          event_type: "Empty Deck Action Tapped",
          event_properties: { action: "preferences" },
        });
        router.push(SceneName.Preferences);
      }}
    >
      <LinkLabel
        fontWeight="medium"
        fontSize="sm"
        style={styles.preferencesLinkLabel}
      >
        {t("swipeRequestFeedback.preferencesLink")}
      </LinkLabel>
    </LinkPressable>
  );
};

/**
 * What the empty deck says and offers, from what the server measured.
 *
 * `filters`: plenty of dogs are nearby and the attribute preferences hid
 * them, so the action is to loosen those. A wider radius is only offered while
 * the server has not already been everywhere. `sparse`: there are not many dogs around yet, so it says
 * so with the real count, and offers to invite someone or to be told when
 * that changes. Anything else keeps the original message.
 */
const EmptyState = () => {
  const { t, i18n } = useTranslation();
  const meta = useSelector(getDeckMeta);
  const reason = meta?.reason ?? null;
  const widenedKm = getWidenedRadiusKm({
    preferredRadiusKm: meta?.preferredRadiusKm,
    reachedAnywhere: meta?.reachedAnywhere,
  });
  // Not `useSuspenseQuery`, same as the share button: the empty state must not
  // go blank while the dog loads. The server only says "filters" when an
  // attribute preference is hiding dogs, so until the dog is known that is the
  // safe assumption.
  const { data: dog } = api.myDog.get.useQuery(undefined, {
    refetchOnMount: false,
  });
  const loosenFilters =
    reason === "filters" && (!dog || hasAttributePreferences(dog));
  const nearby = meta?.supply?.within25km ?? 0;
  const city = meta?.city;

  // The supply count is the server's 25 km, shown in the device's own unit.
  const nearbyRadius = formatBannerDistance(SUPPLY_RADIUS_KM, {
    locale: i18n.language,
    unit: getDeviceDistanceUnit(),
  });
  const copyInput = { city, nearby, nearbyRadius, reason };
  const title = getEmptyTitle(copyInput);
  const description = getEmptyDescription(copyInput);

  return (
    // Still scrollable: the column fits on every phone we support now, but a
    // large accessibility text size can still push the link past the fold.
    <Container style={styles.scroll}>
      <Content>
        <View style={styles.column}>
          {/*
            Its own style rather than the loading spinner's. That one centres
            itself with auto margins on every side, which made the
            illustration absorb the free space and pushed the top of it up
            under the location pill.
          */}
          <LogoLoading
            style={styles.illustration}
            autoPlay
            source={require("@/assets/animations/loadingLogo.json")}
            speed={0.5}
          />
          <Animated.View entering={FadeInDown} exiting={FadeOutDown}>
            <Title fontWeight="bold" style={styles.title}>
              {t(title.key, title.params)}
            </Title>
            <Description
              fontSize="xs"
              color="subtitle"
              style={styles.description}
            >
              {t(description.key, description.params)}
            </Description>
            <View style={styles.actions}>
              {reason === "filters" ? (
                <>
                  {loosenFilters ? <LoosenFiltersButton /> : null}
                  {widenedKm === null ? null : (
                    <WidenRadiusButton
                      km={widenedKm}
                      secondary={loosenFilters}
                    />
                  )}
                </>
              ) : (
                <ShareOwnDogButton />
              )}
              {reason === "sparse" && <NotifyMeButton />}
            </View>
            {/*
              A link rather than a second button. Preferences is the fallback
              for the people the share ask does not land on, and an outlined
              button next to a filled one reads as two equal choices. A thin
              city has no filter to loosen, so it does not offer one.
            */}
            {reason !== "sparse" && !loosenFilters && <PreferencesLink />}
          </Animated.View>
        </View>
      </Content>
    </Container>
  );
};

const SwipeRequestFeedback = ({ deckIsEmpty }: { deckIsEmpty: boolean }) => {
  const offline = useIsOffline();
  const request = useSelector((state: RootReducer) => state.dogs.request);
  const dispatch = useDispatch();
  const hasCardUnderTopCard = useSelector(
    (state: RootReducer) => getActiveCards(state).length > 1,
  );

  // This component sits behind the deck on every render, so mounting says
  // nothing about a deck being empty. It mounts mid-load, with cards, and on
  // the error screen. The event belongs to the one state that is genuinely
  // empty: the request settled, it did not fail, we are online, and there is
  // no card left to act on. `deckIsEmpty` rather than an empty list, because
  // the card that was just swiped stays in the list so it can be swiped back:
  // a deck swiped to the end never empties the list and would never have been
  // counted. The ref re-arms when cards arrive, so a later refetch that
  // returns empty again is a second event while a re-render is not.
  const isEmptyDeck =
    !request.loading && !request.error && !offline && deckIsEmpty;
  const hasReportedEmptyDeck = useRef(false);

  useEffect(() => {
    if (!isEmptyDeck) {
      hasReportedEmptyDeck.current = false;
      return;
    }

    if (hasReportedEmptyDeck.current) return;

    hasReportedEmptyDeck.current = true;
    analytics.track({ event_type: "Empty Deck Shown" });
  }, [isEmptyDeck]);

  // The card under the top one covers all of this, so a loading, offline or
  // error screen here would only keep its animation running where nobody can
  // see it. With one card left it shows again: dragging that card uncovers it.
  if (hasCardUnderTopCard) return null;

  if (request.loading) {
    return (
      <Content>
        <LogoLoading
          style={styles.logoLoading}
          autoPlay
          source={require("@/assets/animations/loadingLogo.json")}
          speed={0.5}
        />
      </Content>
    );
  }

  const refetch = () => dispatch(Actions.dogs.list.refetch());

  if (offline) return <OfflineComponent reset={refetch} />;
  if (request.error) return <RequestErrorComponent reset={refetch} />;

  // Mounting the empty state behind a full deck kept an animation running and
  // asked the server for the dog on behalf of people who never see either.
  if (!deckIsEmpty) return null;

  return <EmptyState />;
};

export default SwipeRequestFeedback;
