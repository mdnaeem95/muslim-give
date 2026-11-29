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
 * One app per environment, installable side by side (spec 19.1). The environment comes from
 * `APP_ENV`, set by the EAS build profile; production builds have no runtime switch.
 * Final identifiers depend on the domain chosen in spec section 22.
 */
const ENVIRONMENTS = {
  development: { id: 'sg.muslimgive.app.dev', name: 'Muslim Give (Dev)' },
  staging: { id: 'sg.muslimgive.app.staging', name: 'Muslim Give (Staging)' },
  production: { id: 'sg.muslimgive.app', name: 'Muslim Give' },
} as const;

type AppEnvironment = keyof typeof ENVIRONMENTS;

const isEnvironment = (value: unknown): value is AppEnvironment =>
  value === 'staging' || value === 'production';

export default ({ config }: ConfigContext): ExpoConfig => {
  // Typed `unknown`: the environment's own typing is looser than it looks.
  const requested: unknown = process.env.APP_ENV;
  const environment: AppEnvironment = isEnvironment(requested) ? requested : 'development';
  const { id, name } = ENVIRONMENTS[environment];
  // Source maps are uploaded only where the token exists (the EAS staging and production builds),
  // so local builds and CI never need it and never try to upload.
  // `SENTRY_SOURCEMAPS=off` (the `staging-plain` profile) builds without the plugin, to tell a
  // Sentry problem from any other build problem.
  const sentryToken: unknown = process.env.SENTRY_AUTH_TOKEN;
  const uploadSourceMaps =
    typeof sentryToken === 'string' &&
    sentryToken !== '' &&
    process.env.SENTRY_SOURCEMAPS !== 'off';
  return {
    ...config,
    name,
    slug: 'muslim-give',
    scheme: 'muslimgive',
    version: '0.1.0',
    orientation: 'portrait',
    userInterfaceStyle: 'light',
    ios: { bundleIdentifier: id, supportsTablet: false },
    android: { package: id },
    plugins: [
      'expo-router',
      'expo-status-bar',
      'expo-sqlite',
      ...(uploadSourceMaps ? [SENTRY_PLUGIN] : []),
    ],
    owner: EAS_OWNER,
    extra: { appEnvironment: environment, eas: { projectId: EAS_PROJECT_ID } },
  };
};
