import type { ConfigContext, ExpoConfig } from 'expo/config';

/** The EAS project (expo.dev/accounts/naeemsani/projects/muslim-give). Not a secret. */
const EAS_OWNER = 'naeemsani';
const EAS_PROJECT_ID = '900e08ee-b3ec-44b2-80cb-056fae95208d';

/** Sentry organisation and project (US region). The auth token is a secret and is never here. */
const SENTRY_PLUGIN: [string, object] = [
  '@sentry/react-native/expo',
  { organization: 'naeem-th', project: 'muslim-give' },
];

/**
 * Permissions the app never uses and must not ask for. A receipt photo is chosen with the system
 * picker, which needs none of them, and Google Play will not accept READ_MEDIA_IMAGES for an app
 * that can use that picker. Listing them here removes them from the final manifest even when a
 * library adds them (spec 14.1: the camera, and notifications once the person agrees, are all the app asks for).
 */
const BLOCKED_ANDROID_PERMISSIONS = [
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
  // Spec 11.3: reminders may arrive up to about 15 minutes late. Play restricts the exact-alarm
  // permissions, so no library may add them.
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
];

/**
 * One app per environment, installable side by side (spec 19.1). The environment comes from
 * `APP_ENV`, set by the EAS build profile; production builds have no runtime switch.
 * Final identifiers depend on the domain chosen in spec section 22.
 */
const ENVIRONMENTS = {
  development: {
    id: 'sg.muslimgive.app.dev',
    name: 'Muslim Give (Dev)',
    iconBackground: '#243B66',
    googleWebClientId: null,
    appleSignIn: false,
    appleWeb: null,
  },
  staging: {
    id: 'sg.muslimgive.app.staging',
    name: 'Muslim Give (Staging)',
    iconBackground: '#7A4A00',
    // Firebase console, muslimgive-staging, Authentication, Sign-in method, Google. Not a secret.
    googleWebClientId: '913550892079-02m7j7ir8jqmsfnhn8qf6b88l8tdb9j6.apps.googleusercontent.com',
    // Sign in with Apple is on for the App ID and the Firebase project (Services ID, key).
    appleSignIn: true,
    // Android's Apple sign-in runs in a browser tab: the Services ID and the `appleAuthCallback`
    // function, which is the return URL set on that Services ID. Not secrets.
    appleWeb: {
      servicesId: 'sg.muslimgive.app.staging.signin',
      callbackUrl:
        'https://asia-southeast1-muslimgive-staging.cloudfunctions.net/appleAuthCallback',
    },
  },
  // An environment with no Web client ID yet has no "Continue with Google" button, and one with
  // `appleSignIn: false` has no "Continue with Apple" button and no Sign in with Apple entitlement.
  production: {
    id: 'sg.muslimgive.app',
    name: 'Muslim Give',
    iconBackground: '#0A4F35',
    // Firebase console, muslimgive-prod, Authentication, Sign-in method, Google. Not a secret.
    googleWebClientId: '653957660262-albhc9sq6n45i2etgdgmn4774eaq8c3i.apps.googleusercontent.com',
    // The production App ID `sg.muslimgive.app` has Sign in with Apple, with its own Services ID
    // and key (docs/firebase-setup.md section 17).
    appleSignIn: true,
    appleWeb: {
      servicesId: 'sg.muslimgive.app.signin',
      callbackUrl: 'https://asia-southeast1-muslimgive-prod.cloudfunctions.net/appleAuthCallback',
    },
  },
} as const;

type AppEnvironment = keyof typeof ENVIRONMENTS;

/**
 * Where the icons of the three apps are (how they are made: assets/icons/README.md). Each
 * environment has its own folder, so the apps can be told apart on a home screen: production is
 * emerald and gold, staging amber and dev navy, both labelled.
 */
const iconFolder = (environment: AppEnvironment): string => `./assets/icons/${environment}`;

/** The splash is the same in every build: the gold mark on the app's emerald. */
const SPLASH = {
  image: './assets/icons/splash.png',
  backgroundColor: '#0A4F35',
  // Android 12 and later crop the splash image to a circle, so the mark has padding in its image.
  imageWidth: 200,
  resizeMode: 'contain',
} as const;

const isEnvironment = (value: unknown): value is AppEnvironment =>
  value === 'staging' || value === 'production';

export default ({ config }: ConfigContext): ExpoConfig => {
  // Typed `unknown`: the environment's own typing is looser than it looks.
  const requested: unknown = process.env.APP_ENV;
  const environment: AppEnvironment = isEnvironment(requested) ? requested : 'development';
  const { id, name, iconBackground, googleWebClientId, appleSignIn, appleWeb } =
    ENVIRONMENTS[environment];
  // Source maps are uploaded only where the token exists (the EAS staging and production builds),
  // so local builds and CI never need it and never try to upload.
  const sentryToken: unknown = process.env.SENTRY_AUTH_TOKEN;
  const uploadSourceMaps = typeof sentryToken === 'string' && sentryToken !== '';
  // Firebase's per-app config files are not secrets, but they differ by environment and stay out of
  // the repository. EAS stores each as a file variable and sets these to the file's path on the
  // build machine; they are unset on a machine without them, and the config then has no path.
  const iosFirebaseFile: unknown = process.env.GOOGLE_SERVICE_INFO_PLIST;
  const androidFirebaseFile: unknown = process.env.GOOGLE_SERVICES_JSON;
  // App Check debug token (spec 12.5): given to development and staging builds only, from an EAS
  // secret, never committed. A production build never carries one.
  const debugToken: unknown = process.env.APP_CHECK_DEBUG_TOKEN;
  const appCheckDebugToken =
    environment !== 'production' && typeof debugToken === 'string' && debugToken !== ''
      ? debugToken
      : undefined;
  return {
    ...config,
    name,
    slug: 'muslim-give',
    scheme: 'muslimgive',
    version: '0.1.0',
    orientation: 'portrait',
    userInterfaceStyle: 'light',
    icon: `${iconFolder(environment)}/icon.png`,
    ios: {
      bundleIdentifier: id,
      supportsTablet: false,
      // The app uses only the encryption built into iOS (HTTPS to Google's servers), which is
      // exempt from export paperwork. This sets `ITSAppUsesNonExemptEncryption` to NO, so App Store
      // Connect does not ask about it on every upload. If the app ever ships its own cipher, change it.
      config: { usesNonExemptEncryption: false },
      // App Attest (spec 12.5) is the production proof that a request comes from the real app. The
      // other environments use debug tokens (docs/firebase-setup.md, section 9), so they do not
      // carry the entitlement. The App ID needs the App Attest capability as well.
      ...(environment === 'production'
        ? {
            entitlements: { 'com.apple.developer.devicecheck.appattest-environment': 'production' },
          }
        : {}),
      // The Sign in with Apple capability, only where it is set up for the identifier.
      ...(appleSignIn ? { usesAppleSignIn: true } : {}),
      ...(typeof iosFirebaseFile === 'string' && iosFirebaseFile !== ''
        ? { googleServicesFile: iosFirebaseFile }
        : {}),
    },
    android: {
      package: id,
      blockedPermissions: BLOCKED_ANDROID_PERMISSIONS,
      adaptiveIcon: {
        foregroundImage: `${iconFolder(environment)}/adaptive-foreground.png`,
        monochromeImage: `${iconFolder(environment)}/adaptive-monochrome.png`,
        backgroundColor: iconBackground,
      },
      ...(typeof androidFirebaseFile === 'string' && androidFirebaseFile !== ''
        ? { googleServicesFile: androidFirebaseFile }
        : {}),
    },
    plugins: [
      'expo-router',
      'expo-status-bar',
      'expo-sqlite',
      '@react-native-firebase/app',
      // iOS: registers the App Check module before Firebase starts (Firebase requires that order).
      // Without it the phone's native Firestore, Storage and Auth calls use the default DeviceCheck
      // provider, which is not registered, and the app sends no token (docs/firebase-setup.md, section 20).
      '@react-native-firebase/app-check',
      // iOS: Firebase pods as dynamic frameworks. Android: React Native Firebase 27 uses Firebase
      // Android BoM 35, whose firebase-auth is built with Kotlin 2.4 metadata, but Expo SDK 58
      // builds with Kotlin 2.2, so the release build failed in `react-native-firebase_auth`
      // (docs/adr/023-android-kotlin-version.md).
      [
        'expo-build-properties',
        { ios: { useFrameworks: 'dynamic' }, android: { kotlinVersion: '2.4.0' } },
      ],
      // The camera is asked for only when the person taps "Take a photo" on a receipt (spec 14.1).
      // Choosing a photo uses the system picker, which needs no library permission.
      [
        'expo-image-picker',
        {
          cameraPermission: 'Muslim Give uses the camera only when you take a photo of a receipt.',
          microphonePermission: false,
          photosPermission: false,
        },
      ],
      'expo-document-picker',
      // Local reminders (spec 11). Adds the iOS notification capability and, on Android, the
      // boot receiver that schedules them again after a restart and the notification permission
      // for Android 13 and later. The exact-alarm permissions are blocked above, not requested.
      'expo-notifications',
      ['expo-splash-screen', SPLASH],
      // Google sign-in (spec 9.4). With Firebase it needs no options: it reads each platform's
      // `googleServicesFile` above, which is why those files are given to the build.
      '@react-native-google-signin/google-signin',
      ...(uploadSourceMaps ? [SENTRY_PLUGIN] : []),
    ],
    owner: EAS_OWNER,
    extra: {
      appEnvironment: environment,
      ...(googleWebClientId === null ? {} : { googleWebClientId }),
      ...(appleSignIn ? { appleSignIn } : {}),
      ...(appleWeb === null ? {} : { appleWeb }),
      ...(appCheckDebugToken === undefined ? {} : { appCheckDebugToken }),
      eas: { projectId: EAS_PROJECT_ID },
    },
  };
};
