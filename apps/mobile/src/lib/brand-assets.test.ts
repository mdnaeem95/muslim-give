import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import createConfig from '../../app.config';

// The tests run with the app's folder as the working directory (the other tests here do the same).
// Not `new URL(..., import.meta.url)`: in this package `URL` is React Native's type, not Node's.
const readBytes = (relative: string): Buffer => readFileSync(join(process.cwd(), relative));

const PNG_RGB = 2;
const PNG_RGBA = 6;

interface PngInfo {
  readonly width: number;
  readonly height: number;
  readonly colourType: number;
}

/** Width, height and colour type from the PNG header; throws if the file is not a PNG. */
function pngInfo(relative: string): PngInfo {
  const bytes = readBytes(relative);
  if (bytes.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error(`${relative}: not a PNG`);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colourType: bytes.readUInt8(25),
  };
}

const ENVIRONMENTS = ['development', 'staging', 'production'] as const;
// `process.env` is `any` in this package, so it is read as `unknown` and narrowed (as app.config.ts does).
const savedValue: unknown = process.env.APP_ENV;
const SAVED_ENVIRONMENT = typeof savedValue === 'string' ? savedValue : undefined;

function configFor(environment: (typeof ENVIRONMENTS)[number]): ReturnType<typeof createConfig> {
  process.env.APP_ENV = environment;
  return createConfig({ config: {} } as Parameters<typeof createConfig>[0]);
}

afterEach(() => {
  if (SAVED_ENVIRONMENT === undefined) delete process.env.APP_ENV;
  else process.env.APP_ENV = SAVED_ENVIRONMENT;
});

describe('app icons and splash (spec 19.1)', () => {
  it.each(ENVIRONMENTS)(
    '%s: the iOS icon is a 1024 square with no transparency, because the OS adds the corners',
    (environment) => {
      const icon = configFor(environment).icon;
      expect(icon).toBe(`./assets/icons/${environment}/icon.png`);
      expect(pngInfo(`assets/icons/${environment}/icon.png`)).toEqual({
        width: 1024,
        height: 1024,
        colourType: PNG_RGB,
      });
    },
  );

  it.each(ENVIRONMENTS)(
    '%s: the Android adaptive icon has a foreground and a monochrome layer, both transparent 1024 squares',
    (environment) => {
      const adaptive = configFor(environment).android?.adaptiveIcon;
      expect(adaptive?.foregroundImage).toBe(
        `./assets/icons/${environment}/adaptive-foreground.png`,
      );
      expect(adaptive?.monochromeImage).toBe(
        `./assets/icons/${environment}/adaptive-monochrome.png`,
      );
      for (const layer of ['adaptive-foreground', 'adaptive-monochrome']) {
        expect(pngInfo(`assets/icons/${environment}/${layer}.png`)).toEqual({
          width: 1024,
          height: 1024,
          colourType: PNG_RGBA,
        });
      }
      expect(adaptive?.backgroundColor).toMatch(/^#[0-9A-F]{6}$/u);
    },
  );

  it('gives the three apps different icons and backgrounds, so they can be told apart', () => {
    const backgrounds = new Set<string | undefined>();
    const icons = new Set<string>();
    for (const environment of ENVIRONMENTS) {
      backgrounds.add(configFor(environment).android?.adaptiveIcon?.backgroundColor);
      icons.add(readBytes(`assets/icons/${environment}/icon.png`).toString('base64'));
    }
    expect(backgrounds.size).toBe(3);
    expect(icons.size).toBe(3);
  });

  it('uses the same emerald for the production icon and the splash screen', () => {
    const production = configFor('production');
    expect(production.android?.adaptiveIcon?.backgroundColor).toBe('#0A4F35');
    const plugins: readonly unknown[] = production.plugins ?? [];
    const splash = plugins.find(
      (entry): entry is [string, unknown] =>
        Array.isArray(entry) && entry[0] === 'expo-splash-screen',
    );
    expect(splash?.[1]).toEqual({
      image: './assets/icons/splash.png',
      backgroundColor: '#0A4F35',
      imageWidth: 200,
      resizeMode: 'contain',
    });
    expect(pngInfo('assets/icons/splash.png')).toEqual({
      width: 1024,
      height: 1024,
      colourType: PNG_RGBA,
    });
  });

  it('has the splash screen package as a dependency, because the plugin needs it to be installed', () => {
    const manifest = JSON.parse(readBytes('package.json').toString('utf8')) as {
      readonly dependencies: Readonly<Record<string, string>>;
    };
    expect(manifest.dependencies['expo-splash-screen']).toMatch(/^~58\./u);
  });
});
