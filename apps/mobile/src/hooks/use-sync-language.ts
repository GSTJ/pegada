import { useEffect } from "react";
import { AppState } from "react-native";

import { getTrcpContext } from "@/contexts/trcp-context";
import i18n from "@/i18n";
import { sendError } from "@/services/error-tracking";
import { createLanguageSync } from "@/services/sync-language";

/**
 * Keeps `User.language` in step with the language the app is showing, so a push
 * to this person is written in it whoever triggered it.
 *
 * Mounted inside the signed-in group: the mutation needs a session, and a
 * signed-out device has no user row to write to. The language can change while
 * the app is open (the profile picker), hence the listener on top of the mount
 * call. A send that failed (offline at launch, a 5xx) is forgotten by the sync,
 * so coming back to the foreground asks again instead of waiting for the next
 * mount, which on a device that stays in memory can be days away.
 */
export const useSyncLanguage = () => {
  useEffect(() => {
    const sync = createLanguageSync({
      send: (language) =>
        getTrcpContext().client.user.setLanguage.mutate({ language }),
      onError: sendError,
    });

    sync(i18n.resolvedLanguage ?? i18n.language);

    const onLanguageChanged = (language: string) => sync(language);
    i18n.on("languageChanged", onLanguageChanged);

    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") sync(i18n.resolvedLanguage ?? i18n.language);
    });

    return () => {
      i18n.off("languageChanged", onLanguageChanged);
      appState.remove();
    };
  }, []);
};
