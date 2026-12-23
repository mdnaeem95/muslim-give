import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, root)), 'utf8');

interface Header {
  readonly key: string;
  readonly value: string;
}
interface HeaderRule {
  readonly source: string;
  readonly headers: readonly Header[];
}
interface HostingConfig {
  readonly public: string;
  readonly cleanUrls: boolean;
  readonly headers: readonly HeaderRule[];
}

const config = (JSON.parse(read('firebase.json')) as { hosting: HostingConfig }).hosting;
const PAGES = [
  'index.html',
  '404.html',
  'privacy/index.html',
  'delete-account/index.html',
  'staff/index.html',
] as const;
/** The pages that run a script of their own. */
const SCRIPTED: readonly string[] = ['delete-account/index.html', 'staff/index.html'];
const pagePath = (page: string): string => `${config.public}/${page}`;

describe('Firebase Hosting site (spec 14.4, 19.1)', () => {
  it('serves the folder that holds the pages, with clean URLs', () => {
    expect(config.public).toBe('hosting/public');
    expect(config.cleanUrls).toBe(true);
    expect(existsSync(fileURLToPath(new URL(config.public, root)))).toBe(true);
  });

  it.each(PAGES)('has %s with a language, a title and the shared stylesheet', (page) => {
    const html = read(pagePath(page));
    expect(html).toContain('<html lang="en">');
    expect(html).toMatch(/<title>[^<]+<\/title>/u);
    expect(html).toContain('href="/styles.css"');
  });

  it.each(PAGES)('%s loads nothing from another site and has no inline style', (page) => {
    const html = read(pagePath(page));
    expect(html).not.toMatch(/(?:src|href)="https?:/u);
    expect(html).not.toMatch(/<style|style="/u);
  });

  it.each(PAGES.filter((page) => !SCRIPTED.includes(page)))('%s has no script at all', (page) => {
    expect(read(pagePath(page))).not.toContain('<script');
  });

  it('gives the deletion page one script from its own site and no inline script', () => {
    const html = read(pagePath('delete-account/index.html'));
    expect(html.match(/<script/gu)).toHaveLength(1);
    expect(html).toContain(
      '<script type="module" src="/delete-account/delete-account-page.js"></script>',
    );
  });

  it('gives the staff console one script from its own site, and keeps it out of search results', () => {
    const html = read(pagePath('staff/index.html'));
    expect(html.match(/<script/gu)).toHaveLength(1);
    expect(html).toContain('<script type="module" src="/staff/staff-page.js"></script>');
    expect(html).toContain('<meta name="robots" content="noindex" />');
  });

  it('keeps the 404 out of search results but not the privacy policy', () => {
    expect(read(pagePath('404.html'))).toContain('<meta name="robots" content="noindex" />');
    expect(read(pagePath('privacy/index.html'))).not.toContain('noindex');
  });

  describe('home page', () => {
    const home = read(pagePath('index.html'));

    it('says the app is not in the stores yet, and offers no store button or sign-up form', () => {
      expect(home).toContain('Coming soon to the App Store and Google Play');
      expect(home).not.toMatch(/<form|<input|<button|apps\.apple\.com|play\.google\.com/iu);
    });

    it('links to the privacy policy, the deletion page and the support address', () => {
      expect(home).toContain('href="/privacy"');
      expect(home).toContain('href="/delete-account"');
      expect(home).toContain('href="mailto:support@muslimgive.app"');
    });

    it('makes the same promises as the privacy policy and no others', () => {
      expect(home).toMatch(/No advertising, no analytics, never sold/u);
      expect(home).toContain('Singapore');
      expect(home).not.toMatch(
        /end-to-end|encrypted|free of charge|\bfree\b|zakat calculator|shariah/iu,
      );
    });

    it('labels the drawn screens as examples and gives each picture a text alternative', () => {
      expect(home).toContain('Sample screen with example figures.');
      expect(home).toContain('Illustrative screens, drawn with example figures.');
      for (const picture of home.matchAll(/<svg\b[^>]*>/gu)) {
        expect(picture[0]).toMatch(/role="img"|aria-hidden="true"/u);
      }
    });

    it('has its own stylesheet, and that file exists', () => {
      expect(home).toContain('href="/home.css"');
      expect(existsSync(fileURLToPath(new URL(`${config.public}/home.css`, root)))).toBe(true);
    });
  });

  describe('privacy policy page (spec 14.1, 14.2, 14.4)', () => {
    const policy = read(pagePath('privacy/index.html'));
    const headings = [...policy.matchAll(/<h2>([^<]+)<\/h2>/gu)].map((match) => match[1]);

    it('is the real policy: no placeholder text, a date, and every section the spec requires', () => {
      expect(policy).not.toMatch(/being finalised|lorem|TODO|TBD/iu);
      expect(policy).toMatch(/Last updated: \d{1,2} [A-Z][a-z]+ \d{4}/u);
      expect(headings).toEqual([
        'In short',
        'Who we are',
        'What we collect',
        'Why we use it',
        'Reminders and notifications',
        'Where it is kept, and who helps us',
        'How long we keep it',
        'Your choices and rights',
        'How we protect it',
        'Children',
        'Changes to this policy',
        'Contact us',
      ]);
    });

    it('names the processors and the Singapore location from the data inventory', () => {
      for (const name of ['Google', 'Apple', 'Sentry', 'Singapore', 'PDPA']) {
        expect(policy).toContain(name);
      }
    });

    it('says who runs the app and who the Data Protection Officer is, with a contact (PDPA)', () => {
      expect(policy).toMatch(/run\s+by\s+one\s+individual\s+based\s+in\s+Singapore/u);
      expect(policy).toMatch(/also\s+its\s+Data\s+Protection\s+Officer/u);
      expect(policy).toMatch(
        /for\s+our\s+Data\s+Protection\s+Officer:\s+<a href="mailto:support@muslimgive\.app">/u,
      );
    });

    it('gives a contact address and links to the deletion page', () => {
      expect(policy).toContain('href="mailto:support@muslimgive.app"');
      expect(policy).toContain('href="/delete-account"');
    });

    it('does not describe features the app does not have yet', () => {
      // Add these back, with their wording, when each ships (docs/hosting.md, "Privacy policy").
      expect(policy).not.toMatch(/analytics|usage count|push (message|notification)/iu);
    });

    it('describes the reminders as they are built: on the phone, no amounts, names only if allowed', () => {
      const section =
        /<h2>Reminders and notifications<\/h2>([\s\S]*?)<\/div>/u.exec(policy)?.[1] ?? '';
      expect(section).toMatch(/scheduled\s+on\s+your\s+phone/u);
      expect(section).toMatch(/never\s+shows\s+an\s+amount/u);
      expect(section).toContain('"Show names in notifications"');
      expect(section).toMatch(/lock\s+screen/u);
    });

    it('states the retention periods of spec 14.2', () => {
      for (const period of ['365 days', '90 days', '35 days', '30 days', '7 days']) {
        expect(policy).toContain(period);
      }
    });
  });

  it('sends the strict content security policy and the other safety headers on every page', () => {
    const all = config.headers.find((rule) => rule.source === '**');
    const byKey = new Map<string, string>(all?.headers.map((h) => [h.key, h.value]));
    expect(byKey.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(byKey.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(byKey.get('X-Content-Type-Options')).toBe('nosniff');
    expect(byKey.get('Referrer-Policy')).toBe('no-referrer');
    expect(byKey.get('X-Frame-Options')).toBe('DENY');
  });

  it('lets only the deletion page run its script and reach sign-in and our own functions', () => {
    const rules = config.headers.filter((rule) => rule.source === '/delete-account');
    expect(rules).toHaveLength(1);
    const csp = rules[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    const connect = /connect-src ([^;]+);/u.exec(csp)?.[1]?.split(' ');
    expect(connect).toEqual([
      'https://identitytoolkit.googleapis.com',
      'https://asia-southeast1-muslimgive-dev.cloudfunctions.net',
      'https://asia-southeast1-muslimgive-staging.cloudfunctions.net',
      'https://asia-southeast1-muslimgive-prod.cloudfunctions.net',
    ]);
    // Hosting applies matching rules in order, so the specific rule must come after "**".
    const sources = config.headers.map((rule) => rule.source);
    expect(sources.indexOf('/delete-account')).toBeGreaterThan(sources.indexOf('**'));
  });

  it('lets the staff console reach sign-in, Firestore and our own functions, and nothing else', () => {
    const rules = config.headers.filter((rule) => rule.source === '/staff');
    expect(rules).toHaveLength(1);
    const csp = rules[0]?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe');
    const connect = /connect-src ([^;]+);/u.exec(csp)?.[1]?.split(' ');
    expect(connect).toEqual([
      "'self'",
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
      'https://asia-southeast1-muslimgive-dev.cloudfunctions.net',
      'https://asia-southeast1-muslimgive-staging.cloudfunctions.net',
      'https://asia-southeast1-muslimgive-prod.cloudfunctions.net',
    ]);
    const sources = config.headers.map((rule) => rule.source);
    expect(sources.indexOf('/staff')).toBeGreaterThan(sources.indexOf('**'));
  });

  it('serves both app-link files as JSON (the Apple file has no extension)', () => {
    for (const source of [
      '/.well-known/apple-app-site-association',
      '/.well-known/assetlinks.json',
    ]) {
      const rule = config.headers.find((r) => r.source === source);
      expect(rule?.headers).toEqual([{ key: 'Content-Type', value: 'application/json' }]);
    }
  });
});

interface AssetLinksStatement {
  readonly relation: readonly string[];
  readonly target: {
    readonly namespace: string;
    readonly package_name: string;
    readonly sha256_cert_fingerprints: readonly string[];
  };
}
interface AppSiteAssociation {
  readonly applinks: {
    readonly details: readonly {
      readonly appIDs: readonly string[];
      readonly components: readonly { readonly '/': string }[];
    }[];
  };
}

describe('App link files (spec 15.2)', () => {
  const links = JSON.parse(
    read(`${config.public}/.well-known/assetlinks.json`),
  ) as AssetLinksStatement[];
  const apple = JSON.parse(
    read(`${config.public}/.well-known/apple-app-site-association`),
  ) as AppSiteAssociation;

  it('lets the production Android app handle links on the site, by its package', () => {
    expect(links).toHaveLength(1);
    expect(links[0]?.relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(links[0]?.target.namespace).toBe('android_app');
    expect(links[0]?.target.package_name).toBe('sg.muslimgive.app');
  });

  it('lists four distinct SHA-256 certificates: three of Google Play, then the upload key', () => {
    const fingerprints = links[0]?.target.sha256_cert_fingerprints ?? [];
    expect(fingerprints).toHaveLength(4);
    expect(new Set(fingerprints).size).toBe(4);
    for (const fingerprint of fingerprints) {
      expect(fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }
  });

  it('lets the production iOS app (team and bundle ID) open only links under /app/', () => {
    expect(apple.applinks.details).toHaveLength(1);
    expect(apple.applinks.details[0]?.appIDs).toEqual(['RF3P52KUZA.sg.muslimgive.app']);
    expect(apple.applinks.details[0]?.components.map((component) => component['/'])).toEqual([
      '/app/*',
    ]);
  });

  it('keeps the site pages out of the claimed path, so they open in the browser', () => {
    expect(existsSync(fileURLToPath(new URL(`${config.public}/app`, root)))).toBe(false);
    for (const page of PAGES) {
      expect(page.startsWith('app/')).toBe(false);
    }
  });
});
