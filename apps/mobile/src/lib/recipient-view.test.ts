import { BUNDLED_LISTS } from '@muslim-give/domain';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isTypedName, recipientChoice, recipientSections, recipientSetup } from './recipient-view';
import type { CopyKey } from './log-view';

const en = JSON.parse(
  readFileSync(join(process.cwd(), 'src', 'i18n', 'en.json'), 'utf8'),
) as Record<string, string>;
const say = (key: CopyKey): string => en[key] ?? key;

function mosques() {
  const setup = recipientSetup('mosque', 'home', 'SG', null, BUNDLED_LISTS);
  if (setup === null) throw new Error('expected a setup');
  return setup;
}
function charities() {
  const setup = recipientSetup('charity', 'home', 'SG', null, BUNDLED_LISTS);
  if (setup === null) throw new Error('expected a setup');
  return setup;
}

describe('which recipient field a gift gets (spec 10.1, R-CTY-05)', () => {
  it('is a plain text box for an individual', () => {
    expect(recipientSetup('individual', 'home', 'SG', null, BUNDLED_LISTS)).toBeNull();
  });

  it('uses the home country list for a gift at home', () => {
    expect(mosques().list?.id).toBe('mosques-SG');
    expect(charities().list?.id).toBe('charities-SG');
    expect(recipientSetup('mosque', 'home', 'MY', 'SG', BUNDLED_LISTS)?.list).toBeNull();
  });

  it('uses the chosen country overseas, and the symbolic mosques for Saudi Arabia', () => {
    expect(recipientSetup('mosque', 'overseas', 'SG', 'SA', BUNDLED_LISTS)?.list?.id).toBe(
      'mosques-SA-symbolic',
    );
    expect(recipientSetup('charity', 'overseas', 'SG', 'SA', BUNDLED_LISTS)?.list).toBeNull();
    expect(recipientSetup('mosque', 'overseas', 'SG', null, BUNDLED_LISTS)?.list).toBeNull();
  });

  it('uses a newer list from the server in place of the bundled one, and none when it is missing', () => {
    const served = {
      id: 'mosques-SG',
      version: 2,
      items: [{ id: 'n', name: 'Masjid New', active: true }],
    };
    expect(recipientSetup('mosque', 'home', 'SG', null, { 'mosques-SG': served })?.list).toBe(
      served,
    );
    expect(recipientSetup('mosque', 'home', 'SG', null, {})?.list).toBeNull();
  });

  it('has no list where the person types the name', () => {
    expect(recipientSetup('charity', 'home', 'MY', null, BUNDLED_LISTS)).toEqual({
      kind: 'charity',
      list: null,
    });
  });
});

describe('the picker sections', () => {
  it('lists the mosques then "Other", with no "Used before" for a mosque', () => {
    const sections = recipientSections(mosques(), '', ['Local Fund'], '', say);
    expect(sections).toHaveLength(2);
    expect(sections[0]?.data).toHaveLength(70);
    expect(sections[1]?.data.map((row) => row.label)).toEqual(['Other (type name)']);
  });

  it('puts "Used before" between the charity list and "Other"', () => {
    const sections = recipientSections(
      charities(),
      '',
      ['Local Fund', 'Jamiyah Singapore'],
      '',
      say,
    );
    expect(sections.map((section) => section.title)).toEqual([null, 'Used before', null]);
    expect(sections[1]?.data.map((row) => row.label)).toEqual(['Local Fund']);
  });

  it('narrows the list and "Used before" by what was typed, and keeps "Other"', () => {
    const sections = recipientSections(charities(), 'loc', ['Local Fund', 'Zakat Aid'], '', say);
    expect(sections[0]?.data).toEqual([]);
    expect(sections[1]?.data.map((row) => row.label)).toEqual(['Local Fund']);
    expect(sections.at(-1)?.data[0]?.key).toBe('other');
  });

  it('puts names that start with the text first for a mosque search', () => {
    const [list] = recipientSections(mosques(), 'sultan', [], '', say);
    expect(list?.data.map((row) => row.label)).toEqual(['Masjid Sultan']);
  });

  it('marks the chosen name as selected, never "Other"', () => {
    const [list, other] = recipientSections(mosques(), 'sultan', [], 'Masjid Sultan', say);
    expect(list?.data[0]?.selected).toBe(true);
    expect(list?.data[0]?.accessibilityLabel).toBe('Masjid Sultan');
    expect(other?.data[0]?.selected).toBe(false);
  });

  it('offers only "Other" where there is no list', () => {
    const none = recipientSections({ kind: 'charity', list: null }, '', ['Local Fund'], '', say);
    expect(none.map((section) => section.data.map((row) => row.label))).toEqual([
      [],
      ['Local Fund'],
      ['Other (type name)'],
    ]);
  });
});

describe('what a tapped row means', () => {
  it('fills in a list name', () => {
    const [list] = recipientSections(mosques(), 'sultan', [], '', say);
    const key = list?.data[0]?.key ?? '';
    expect(recipientChoice(mosques(), key, [])).toEqual({ kind: 'name', name: 'Masjid Sultan' });
  });

  it('fills in a name used before, and opens the text box for "Other"', () => {
    expect(recipientChoice(charities(), 'used:Local Fund', ['Local Fund'])).toEqual({
      kind: 'name',
      name: 'Local Fund',
    });
    expect(recipientChoice(charities(), 'other', [])).toEqual({ kind: 'other' });
  });

  it('ignores a row that is not there any more', () => {
    expect(recipientChoice(charities(), 'used:Gone', ['Local Fund'])).toBeNull();
    expect(recipientChoice(charities(), 'item:nope', [])).toBeNull();
    expect(recipientChoice({ kind: 'mosque', list: null }, 'item:x', [])).toBeNull();
  });
});

describe('whether the text box starts open', () => {
  it('is closed for an empty name, a listed name and a name used before', () => {
    expect(isTypedName(charities(), '', [])).toBe(false);
    expect(isTypedName(charities(), 'Jamiyah Singapore', [])).toBe(false);
    expect(isTypedName(charities(), 'Local Fund', ['Local Fund'])).toBe(false);
    expect(isTypedName({ kind: 'mosque', list: null }, '', [])).toBe(false);
  });

  it('is open for a name that is in neither, as when editing an old entry', () => {
    expect(isTypedName(charities(), 'Village Aid', ['Local Fund'])).toBe(true);
    expect(isTypedName(mosques(), 'Surau Kampung', ['Surau Kampung'])).toBe(true);
    expect(isTypedName({ kind: 'charity', list: null }, 'Anything', [])).toBe(true);
  });
});
