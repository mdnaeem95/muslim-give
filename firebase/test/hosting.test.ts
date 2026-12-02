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
] as const;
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

  it.each(PAGES)('%s loads nothing from another site and has no inline script or style', (page) => {
    const html = read(pagePath(page));
    expect(html).not.toMatch(/(?:src|href)="https?:/u);
    expect(html).not.toMatch(/<script|<style|style="/u);
  });

  it('keeps the placeholder legal pages and the 404 out of search results', () => {
    for (const page of ['404.html', 'privacy/index.html', 'delete-account/index.html']) {
      expect(read(pagePath(page))).toContain('<meta name="robots" content="noindex" />');
    }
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
