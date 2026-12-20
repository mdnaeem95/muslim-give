import createConfig from '../../app.config';

const ENVIRONMENTS = ['development', 'staging', 'production'] as const;
const APP_ATTEST = 'com.apple.developer.devicecheck.appattest-environment';
// `process.env` is `any` in this package, so it is read as `unknown` and narrowed (as app.config.ts does).
const savedValue: unknown = process.env.APP_ENV;
const SAVED_ENVIRONMENT = typeof savedValue === 'string' ? savedValue : undefined;

function iosFor(
  environment: (typeof ENVIRONMENTS)[number],
): NonNullable<ReturnType<typeof createConfig>['ios']> {
  process.env.APP_ENV = environment;
  const config = createConfig({ config: {} } as Parameters<typeof createConfig>[0]);
  if (config.ios === undefined) throw new Error('the config has no iOS section');
  return config.ios;
}

afterEach(() => {
  if (SAVED_ENVIRONMENT === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = SAVED_ENVIRONMENT;
});

describe('iOS build settings (spec 12.5, 14.3)', () => {
  it('asks for App Attest in production only, in the production environment of Apple', () => {
    const entitlement: unknown = iosFor('production').entitlements?.[APP_ATTEST];
    expect(entitlement).toBe('production');
  });

  it.each(['development', 'staging'] as const)(
    '%s: has no App Attest entitlement, because it proves itself with a debug token',
    (environment) => {
      expect(iosFor(environment).entitlements).toBeUndefined();
    },
  );

  it.each(ENVIRONMENTS)(
    '%s: registers the App Check module before Firebase starts, or iOS gets no token',
    (environment) => {
      process.env.APP_ENV = environment;
      const config = createConfig({ config: {} } as Parameters<typeof createConfig>[0]);
      const names = (config.plugins ?? []).map((plugin) =>
        typeof plugin === 'string' ? plugin : plugin[0],
      );
      expect(names).toContain('@react-native-firebase/app-check');
    },
  );

  it.each(ENVIRONMENTS)('%s: says the app uses no encryption beyond iOS itself', (environment) => {
    expect(iosFor(environment).config?.usesNonExemptEncryption).toBe(false);
  });
});
