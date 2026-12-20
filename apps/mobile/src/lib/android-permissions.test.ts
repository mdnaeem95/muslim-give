import createConfig from '../../app.config';

const ENVIRONMENTS = ['development', 'staging', 'production'] as const;
const MEDIA_PERMISSIONS = [
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
];
// `process.env` is `any` in this package, so it is read as `unknown` and narrowed (as app.config.ts does).
const savedValue: unknown = process.env.APP_ENV;
const SAVED_ENVIRONMENT = typeof savedValue === 'string' ? savedValue : undefined;

function blockedFor(environment: (typeof ENVIRONMENTS)[number]): readonly string[] {
  process.env.APP_ENV = environment;
  const config = createConfig({ config: {} } as Parameters<typeof createConfig>[0]);
  return config.android?.blockedPermissions ?? [];
}

afterEach(() => {
  if (SAVED_ENVIRONMENT === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = SAVED_ENVIRONMENT;
});

describe('Android permissions (spec 14.1)', () => {
  it.each(ENVIRONMENTS)(
    '%s: the photo and video library permissions are removed from the manifest',
    (environment) => {
      const blocked = blockedFor(environment);
      for (const permission of MEDIA_PERMISSIONS) {
        expect(blocked).toContain(permission);
      }
    },
  );

  it('does not block the camera, which receipts need', () => {
    expect(blockedFor('production')).not.toContain('android.permission.CAMERA');
  });
});
