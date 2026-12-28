import type { ExpoConfig } from "expo/config";

// The primary/fallback locale's native strings (permission descriptions,
// etc.), also used verbatim by the `locales` map below. Reused here to
// seed Android's base values/strings.xml via withDefaultLocaleStrings,
// see that plugin's file for why this is needed.
const enNativeStrings = require("@pegada/shared/i18n/locales/en/native.json");
// Platform-specific sections must NOT leak into Android's strings.xml --
// "android" isn't a valid string resource key there.
const { android: _androidNativeStrings, ...defaultLocaleNativeStrings } =
  enNativeStrings;

// The posthog-react-native/expo config plugin wires a sourcemap-upload step
// into the generated Xcode "Bundle React Native code and images" build phase
// and the Android Gradle release bundle task (see posthog-react-native's
// tooling/posthog-xcode.sh and tooling/posthog.gradle). The Gradle side
// already skips debug variants on its own; the Xcode side does not -- it
// would run (and hard-fail the build) on ANY config, including a Debug
// build on a real device, if posthog-cli can't authenticate.
//
// Only apply the plugin when POSTHOG_CLI_API_KEY is present so a bare local
// `expo prebuild`/`expo run:ios`/`expo run:android` (no EAS env, no
// POSTHOG_CLI_* exported) never gets the upload step injected at all -- the
// generated native project simply doesn't contain it, so there's nothing to
// fail. CI (release-mobile.yml's `eas build --local`) and EAS-managed builds
// pull POSTHOG_CLI_API_KEY from the EAS "production" environment, so the
// plugin activates there automatically.
const posthogSourcemapsEnabled = Boolean(process.env.POSTHOG_CLI_API_KEY);
// Rebuilding the same release can encounter a symbol set uploaded by an
// earlier build. Keep that conflict from failing the native archive.
const posthogSourcemapPlugins: NonNullable<ExpoConfig["plugins"]> =
  posthogSourcemapsEnabled
    ? [
        "./plugins/with-posthog-release-version",
        ["posthog-react-native/expo", { skipOnConflict: true }],
      ]
    : [];

const config: ExpoConfig = {
  /**
   * The store-facing marketing version. Bump this for every release --
   * it's what shows up in the App Store/Play Store and what
   * `scripts/tag-release.sh` tags -- native change or not.
   *
   * It used to double as the OTA runtime via `runtimeVersion: { policy:
   * "appVersion" }`, which meant EVERY version bump (including a JS-only
   * release with nothing native in it) moved the runtime and cut off every
   * install still on the old one until a new store build reached them. That
   * shipped v1.7.2's two security fixes to prod over OTA fine, but the next
   * routine version bump would have stranded them for no reason.
   *
   * `runtimeVersion` below is now pinned on its own and only needs to move
   * when a change actually requires a new native binary (new native module,
   * config plugin, permission, entitlement -- see the process rule on #233).
   */
  version: "1.7.4",
  /**
   * Pinned to what's already embedded in the last shipped binaries (Android
   * 1.7.2 build 89 in Play production, iOS's most recent submission) so this
   * value doesn't change just because `version` above does. Bump this only
   * alongside an actual native-requiring change, and expect an
   * `release/ota-<old-runtime>` backport branch (see `release/ota-1.6.2`)
   * for whoever hasn't picked up the new binary yet.
   */
  runtimeVersion: "1.7.4",
  name: "Pegada",
  scheme: "pegada",
  slug: "pegada",
  icon: "./src/assets/images/icon.png",
  orientation: "portrait",
  platforms: ["ios", "android"],
  primaryColor: "#EE61A1",
  updates: {
    url: "https://u.expo.dev/cadfd124-f01c-4d16-910e-1455f62a3b03",
    // The longest a cold start holds the splash for the update check. At 10000 a
    // hanging or slow network cost 10 s on every launch. Not 0 either: these 2 s
    // are what lets a rollback reach a phone whose update crashes at launch, see
    // "When an update crashes at launch" in CONTRIBUTING.md.
    fallbackToCacheTimeout: 2000,
  },

  experiments: {
    reactCompiler: true,
    typedRoutes: true,
    tsconfigPaths: true,
  },
  plugins: [
    // Generates the shared `targets/pegada-widgets` WidgetKit extension
    // target (home-screen widgets, Live Activities, Control Center controls)
    // at prebuild time. iOS allows one widget extension per app, so every
    // widget-family feature registers in PegadaWidgetsBundle.swift instead
    // of adding a target. Team ID comes from EAS credentials at build time;
    // local sim builds don't sign.
    "@bacons/apple-targets",
    "expo-secure-store",
    "expo-notifications",
    "expo-localization",
    "expo-router",
    "expo-quick-actions",
    // react-native-maps 1.20+ enables Google Maps via its own config plugin.
    // The deprecated `ios.config.googleMapsApiKey` / `android.config.googleMaps`
    // fields make Expo prebuild reference a `react-native-google-maps` podspec
    // that no longer exists in 1.27, which breaks `pod install` on iOS.
    [
      "react-native-maps",
      {
        iosGoogleMapsApiKey: process.env.EXPO_PUBLIC_IOS_GOOGLE_MAPS_API_KEY,
        androidGoogleMapsApiKey:
          process.env.EXPO_PUBLIC_ANDROID_GOOGLE_MAPS_API_KEY,
      },
    ],
    [
      "expo-build-properties",
      {
        ios: {
          // https://docs.page/invertase/react-native-google-mobile-ads#optionally-configure-ios-static-frameworks
          useFrameworks: "static",
        },
        android: {
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          // The size win is in AndroidX, Kotlin, Guava and the like. Libraries
          // that JS, C++ or reflection reach by name save almost nothing, and a
          // renamed class there only fails at runtime, so they stay whole. Play
          // services too: purchases and ads can't be tested on an emulator.
          extraProguardRules: [
            // https://docs.page/invertase/react-native-google-mobile-ads/european-user-consent#handling-consent
            "com.google.android.gms",
            "com.google.android.ump",
            "app.pegada",
            "expo.modules",
            "com.facebook.react",
            "com.swmansion",
            "com.margelo.nitro",
            "com.unistyles",
            "com.horcrux.svg",
            "com.airbnb.android.react.lottie",
            "com.rnmaps",
            "com.canhub.cropper",
            "com.revenuecat.purchases",
            "com.android.billingclient",
            "io.invertase.googlemobileads",
            "com.google.firebase.messaging",
            "com.posthog",
          ]
            .map((name) => `-keep class ${name}.** { *; }`)
            .join("\n"),
        },
      },
    ],
    [
      "expo-tracking-transparency",
      {
        userTrackingPermission:
          "The app tracks anonymous data to improve user experience, we respect your privacy.",
      },
    ],
    [
      "expo-font",
      {
        fonts: [
          // Expo does not support importing from non-relative paths here yet
          "./../../packages/shared/themes/fonts/Gilroy-Bold.ttf",
          "./../../packages/shared/themes/fonts/Gilroy-ExtraBold.ttf",
          "./../../packages/shared/themes/fonts/Gilroy-Light.ttf",
          "./../../packages/shared/themes/fonts/Gilroy-Medium.ttf",
          "./../../packages/shared/themes/fonts/Gilroy-Regular.ttf",
          "./../../packages/shared/themes/fonts/Gilroy-SemiBold.ttf",
        ],
      },
    ],
    [
      "react-native-google-mobile-ads",
      {
        androidAppId: "ca-app-pub-6276873083446538~7961105320",
        iosAppId: "ca-app-pub-6276873083446538~9769011019",
        skAdNetworkItems: [
          "cstr6suwn9.skadnetwork",
          "4fzdc2evr5.skadnetwork",
          "4pfyvq9l8r.skadnetwork",
          "2fnua5tdw4.skadnetwork",
          "ydx93a7ass.skadnetwork",
          "5a6flpkh64.skadnetwork",
          "p78axxw29g.skadnetwork",
          "v72qych5uu.skadnetwork",
          "ludvb6z3bs.skadnetwork",
          "cp8zw746q7.skadnetwork",
          "c6k4g5qg8m.skadnetwork",
          "s39g8k73mm.skadnetwork",
          "3qy4746246.skadnetwork",
          "3sh42y64q3.skadnetwork",
          "f38h382jlk.skadnetwork",
          "hs6bdukanm.skadnetwork",
          "v4nxqhlyqp.skadnetwork",
          "wzmmz9fp6w.skadnetwork",
          "yclnxrl5pm.skadnetwork",
          "t38b2kh725.skadnetwork",
          "7ug5zh24hu.skadnetwork",
          "9rd848q2bz.skadnetwork",
          "y5ghdn5j9k.skadnetwork",
          "n6fk4nfna4.skadnetwork",
          "v9wttpbfk9.skadnetwork",
          "n38lu8286q.skadnetwork",
          "47vhws6wlr.skadnetwork",
          "kbd757ywx3.skadnetwork",
          "9t245vhmpl.skadnetwork",
          "a2p9lx4jpn.skadnetwork",
          "22mmun2rn5.skadnetwork",
          "4468km3ulz.skadnetwork",
          "2u9pt9hc89.skadnetwork",
          "8s468mfl3y.skadnetwork",
          "av6w8kgt66.skadnetwork",
          "klf5c3l5u5.skadnetwork",
          "ppxm28t8ap.skadnetwork",
          "424m5254lk.skadnetwork",
          "ecpz2srf59.skadnetwork",
          "uw77j35x4d.skadnetwork",
          "mlmmfzh3r3.skadnetwork",
          "578prtvx9j.skadnetwork",
          "4dzt52r2t5.skadnetwork",
          "gta9lk7p23.skadnetwork",
          "e5fvkxwrpn.skadnetwork",
          "8c4e2ghe7u.skadnetwork",
          "zq492l623r.skadnetwork",
          "3rd42ekr43.skadnetwork",
          "3qcr597p9d.skadnetwork",
        ],
      },
    ],
    [
      "expo-updates",
      {
        username: "gstj",
      },
    ],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "The app uses your location to find doggies near you.",
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "The app allows you to choose photos for your doggie's profile.",
        cameraPermission:
          "The app allows you to take photos for your doggie's profile.",
      },
    ],
    // Wires the source-controlled `Pegada.storekit` fixture into the iOS
    // scheme so simulator runs (local + CI) can resolve real product pricing
    // without an App Store sandbox session. Plugin is a no-op when the file
    // is missing or when the platform isn't iOS.
    "./plugins/with-store-kit-configuration",
    // Seeds Android's base (unqualified) values/strings.xml with the
    // primary locale's native strings. Without this, Android Lint's
    // ExtraTranslation check treats every string in locales.en /
    // locales["pt-BR"] as an orphaned translation (present in a
    // locale-tagged resource file, absent from the default one) and
    // FAILS gradlew bundleRelease -- this is what killed the 2026-07-05
    // overnight EAS cloud build. See withDefaultLocaleStrings.js.
    [
      "./plugins/with-default-locale-strings",
      { stringsByKey: defaultLocaleNativeStrings },
    ],
    // Applies the user's in-app theme choice (mirrored to NSUserDefaults by
    // ThemeProvider) to the iOS window before the splash screen renders, so
    // a forced dark theme boots with a dark splash instead of blinking
    // white->dark on light-mode devices. See withInitialThemeOverride.js.
    "./plugins/with-initial-theme-override",
    // Android blocks cleartext HTTP from API 28 on and expo prebuild emits no
    // `usesCleartextTraffic`, so a Release build pointed at a local
    // http:// API cannot reach it -- with no error, just dead requests. The
    // plugin turns it on only when EXPO_PUBLIC_API_URL is http and the env is
    // not production. See withCleartextTraffic.js.
    "./plugins/with-cleartext-traffic",
    // Sourcemap upload for Release native builds only (see
    // posthogSourcemapsEnabled above) -- omitted entirely from the plugins
    // list otherwise, so a plain local build never has the upload step in
    // its generated Xcode/Gradle project.
    ...posthogSourcemapPlugins,
  ],
  androidStatusBar: {
    barStyle: "dark-content",
    backgroundColor: "#ffffff",
  },
  android: {
    playStoreUrl: "https://play.google.com/store/apps/details?id=app.pegada",
    permissions: ["com.google.android.gms.permission.AD_ID"],
    // Android 12 replaced the full-screen splash with an icon window, and
    // prebuild CONTAINs whatever it is given into a 200 dp square before
    // centring it on the 288 dp canvas. Feeding it the full-screen
    // `splash-android*.png` compositions (1724x3728 at @4x) left the wordmark
    // at 54 dp. These are the same artwork cropped tight to the wordmark by
    // scripts/generate-android-splash-icon.sh, which reads the full-screen
    // files and leaves them in place as the source.
    splash: {
      mdpi: "./src/assets/images/splash-android-icon.png",
      hdpi: "./src/assets/images/splash-android-icon@1.5x.png",
      xhdpi: "./src/assets/images/splash-android-icon@2x.png",
      xxhdpi: "./src/assets/images/splash-android-icon@3x.png",
      xxxhdpi: "./src/assets/images/splash-android-icon@4x.png",
      backgroundColor: "#FFFFFF",
      dark: {
        mdpi: "./src/assets/images/splash-android-icon.png",
        hdpi: "./src/assets/images/splash-android-icon@1.5x.png",
        xhdpi: "./src/assets/images/splash-android-icon@2x.png",
        xxhdpi: "./src/assets/images/splash-android-icon@3x.png",
        xxxhdpi: "./src/assets/images/splash-android-icon@4x.png",
        backgroundColor: "#000000",
      },
    },
    googleServicesFile: "./google-services.json",
    adaptiveIcon: {
      foregroundImage: "./src/assets/images/adaptive-icon.png",
      // Android recolors this white silhouette for themed icons.
      monochromeImage: "./src/assets/images/adaptive-icon-monochrome.png",
      backgroundColor: "#FFFFFF",
    },
    package: "app.pegada",
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        // A wildcard host ("*.pegada.app") makes Android's autoVerify
        // handshake against /.well-known/assetlinks.json unreliable, so the
        // hosts that actually serve that file are listed explicitly instead.
        //
        // "/pt-br/dog" is listed beside "/dog" because next-intl runs with
        // `localePrefix: "as-needed"` and 307s a `Accept-Language: pt-BR`
        // browser from /dog/<id> to /pt-br/dog/<id>, so that is the URL a
        // Brazilian user copies and shares. Kept in step with the iOS AASA
        // (apps/nextjs .well-known/apple-app-site-association) and with the
        // expo-router routes under src/app by the consistency test in
        // apps/nextjs/tests/apple-app-site-association.test.mjs.
        data: [
          {
            scheme: "https",
            host: "pegada.app",
            pathPrefix: "/dog",
          },
          {
            scheme: "https",
            host: "pegada.app",
            pathPrefix: "/pt-br/dog",
          },
          {
            scheme: "https",
            host: "www.pegada.app",
            pathPrefix: "/dog",
          },
          {
            scheme: "https",
            host: "www.pegada.app",
            pathPrefix: "/pt-br/dog",
          },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  userInterfaceStyle: "automatic",
  locales: {
    en: require(`@pegada/shared/i18n/locales/en/native.json`),
    "pt-BR": require(`@pegada/shared/i18n/locales/pt-BR/native.json`),
  },
  ios: {
    appStoreUrl: "https://apps.apple.com/app/id6450865592",
    infoPlist: {
      CFBundleAllowMixedLocalizations: true,
      NSSupportsLiveActivities: true,
    },
    splash: {
      backgroundColor: "#FFFFFF",
      image: "./src/assets/images/splash-ios.png",
      dark: {
        image: "./src/assets/images/splash-ios.png",
        backgroundColor: "#000000",
      },
    },
    googleServicesFile: "./GoogleService-Info.plist",
    // Expo stops inheriting the top-level icon once any iOS variant is set,
    // so the light icon must be explicit beside the dark one.
    //
    // Keep icon-tinted.png unwired for now. Expo SDK 55 flattens non-dark
    // variants onto white during prebuild, which breaks tinted mode.
    icon: {
      light: "./src/assets/images/icon.png",
      dark: "./src/assets/images/icon-dark.png",
    },
    config: {
      usesNonExemptEncryption: false,
    },
    bundleIdentifier: "app.pegada",
    associatedDomains: ["applinks:pegada.app", "applinks:www.pegada.app"],
  },
  extra: {
    oneSignalAppId: "",
    eas: {
      projectId: "cadfd124-f01c-4d16-910e-1455f62a3b03",
    },
  },
};

export default config;
