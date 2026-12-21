import {
  FIELD_LIMITS,
  changeCategory,
  changeWhere,
  checkDraft,
  chooseCountry,
  chooseCurrency,
  defaultOccasion,
  draftFromDonation,
  initialDraft,
  resetAfterSave,
  type CheckedDonation,
  type DonationDraft,
  type FormContext,
  type FormErrors,
} from './donation-form.js';
import { d } from './test-support.js';

const single: FormContext = {
  home: { homeCountry: 'SG', homeCurrency: 'SGD' },
  maritalStatus: 'single',
  today: d('2026-11-30'),
};
const married: FormContext = { ...single, maritalStatus: 'married' };

/** A draft that is valid as it stands, so each test breaks one thing. */
function valid(overrides: Partial<DonationDraft> = {}): DonationDraft {
  return {
    ...initialDraft(single),
    amountText: '10',
    relationship: 'friends',
    ...overrides,
  };
}

function accepted(draft: DonationDraft, context: FormContext = single): CheckedDonation {
  const result = checkDraft(draft, context);
  if (!result.ok) throw new Error(`expected a valid form: ${JSON.stringify(result.error)}`);
  return result.value;
}

function rejected(draft: DonationDraft, context: FormContext = single): FormErrors {
  const result = checkDraft(draft, context);
  if (result.ok) throw new Error('expected errors');
  return result.error;
}

describe('R-LOG-02 a fresh form', () => {
  it('starts at home, to an individual, sadaqah, for oneself, dated today', () => {
    expect(initialDraft(single)).toEqual({
      where: 'home',
      countryCode: null,
      currency: null,
      amountText: '',
      category: 'individual',
      relationship: null,
      side: null,
      line: null,
      recipientName: '',
      occasion: 'none',
      occasionOther: '',
      givingType: 'sadaqah',
      onBehalf: 'self',
      onBehalfName: '',
      date: '2026-11-30',
      note: '',
    });
  });
});

describe('spec 10.1 occasion default follows the choices', () => {
  it('is Friday prayer for a mosque at home, and none otherwise', () => {
    expect(defaultOccasion('mosque', 'home')).toBe('friday_prayer');
    expect(defaultOccasion('mosque', 'overseas')).toBe('none');
    expect(defaultOccasion('charity', 'home')).toBe('none');
    expect(defaultOccasion('individual', 'home')).toBe('none');
  });

  it('follows the category while the occasion is still the default', () => {
    const mosque = changeCategory(initialDraft(single), 'mosque');
    expect(mosque.occasion).toBe('friday_prayer');
    expect(changeCategory(mosque, 'charity').occasion).toBe('none');
  });

  it('keeps an occasion the person chose', () => {
    const chosen = { ...initialDraft(single), occasion: 'ramadan' } as DonationDraft;
    expect(changeCategory(chosen, 'mosque').occasion).toBe('ramadan');
    expect(changeWhere(changeCategory(chosen, 'mosque'), 'overseas').occasion).toBe('ramadan');
  });

  it('follows where the gift was made for a mosque', () => {
    const mosque = changeCategory(initialDraft(single), 'mosque');
    expect(changeWhere(mosque, 'overseas').occasion).toBe('none');
  });
});

describe('changing "Given to"', () => {
  it('clears the recipient but keeps the relationship', () => {
    const draft = valid({ recipientName: 'Aisha', side: 'spouse', line: 'maternal' });
    const next = changeCategory(draft, 'mosque');
    expect(next.recipientName).toBe('');
    expect(next.relationship).toBe('friends');
    expect(next.side).toBe('spouse');
    expect(next.line).toBe('maternal');
  });

  it('returns the same draft when nothing changed', () => {
    const draft = valid();
    expect(changeCategory(draft, 'individual')).toBe(draft);
  });
});

describe('the recipient follows the country (spec 10.1, R-CTY-05)', () => {
  const inSaudi = (): DonationDraft =>
    chooseCountry(changeCategory(changeWhere(valid(), 'overseas'), 'mosque'), 'SA');

  it('preselects Masjid al-Haram for a mosque overseas in Saudi Arabia', () => {
    expect(inSaudi().recipientName).toBe('Masjid al-Haram');
    const charity = chooseCountry(changeWhere(valid(), 'overseas'), 'SA');
    expect(charity.recipientName).toBe('');
  });

  it('preselects it when the category is switched to mosque after the country', () => {
    const away = chooseCountry(changeWhere(valid(), 'overseas'), 'SA');
    expect(changeCategory(away, 'mosque').recipientName).toBe('Masjid al-Haram');
  });

  it('does not carry a recipient from one country to another', () => {
    const typed = { ...inSaudi(), recipientName: 'Masjid Quba' };
    expect(chooseCountry(typed, 'MY').recipientName).toBe('');
    expect(chooseCountry(typed, 'SA').recipientName).toBe('Masjid Quba');
  });

  it('keeps a name typed before the first country was chosen', () => {
    const typed = changeCategory(changeWhere(valid(), 'overseas'), 'charity');
    expect(chooseCountry({ ...typed, recipientName: 'Local Fund' }, 'MY').recipientName).toBe(
      'Local Fund',
    );
  });
});

describe('changing "Where did you give?"', () => {
  it('forgets the country and currency when going home', () => {
    const away = chooseCountry(changeWhere(valid(), 'overseas'), 'MY');
    const home = changeWhere(away, 'home');
    expect(home.countryCode).toBeNull();
    expect(home.currency).toBeNull();
    expect(home.amountText).toBe('');
    expect(home.recipientName).toBe('');
  });

  it('clears the amount and recipient when going overseas', () => {
    const next = changeWhere(valid({ recipientName: 'Aisha' }), 'overseas');
    expect(next.where).toBe('overseas');
    expect(next.amountText).toBe('');
    expect(next.recipientName).toBe('');
  });

  it('returns the same draft when nothing changed', () => {
    const draft = valid();
    expect(changeWhere(draft, 'home')).toBe(draft);
  });
});

describe('R-CTY-01 choosing a country fills its currency', () => {
  it('sets the currency from the country and clears an amount typed in another currency', () => {
    const typed = { ...changeWhere(valid(), 'overseas'), amountText: '5' };
    const next = chooseCountry(typed, 'MY');
    expect(next.countryCode).toBe('MY');
    expect(next.currency).toBe('MYR');
    expect(next.amountText).toBe('');
  });

  it('keeps the amount when the currency does not change', () => {
    const first = chooseCountry(changeWhere(valid(), 'overseas'), 'MY');
    const typed = { ...first, amountText: '5' };
    expect(chooseCountry(typed, 'MY').amountText).toBe('5');
  });

  it('keeps the current currency for a code it does not know', () => {
    const first = chooseCountry(changeWhere(valid(), 'overseas'), 'MY');
    const next = chooseCountry(first, 'ZZ');
    expect(next.countryCode).toBe('ZZ');
    expect(next.currency).toBe('MYR');
  });

  it('lets the person change the currency, clearing digits that may not fit', () => {
    const first = { ...chooseCountry(changeWhere(valid(), 'overseas'), 'MY'), amountText: '5.50' };
    expect(chooseCurrency(first, 'MYR').amountText).toBe('5.50');
    const next = chooseCurrency(first, 'JPY');
    expect(next.currency).toBe('JPY');
    expect(next.amountText).toBe('');
  });
});

describe('R-LOG-01 a valid form becomes a donation', () => {
  it('builds a home gift from the home country and currency', () => {
    const { donation, confirmAmount } = accepted(valid({ amountText: '12.50' }));
    expect(donation).toEqual({
      date: '2026-11-30',
      amountMinor: 1250,
      currency: 'SGD',
      countryCode: 'SG',
      category: 'individual',
      recipientName: null,
      relationship: 'friends',
      relationshipSide: null,
      relationshipLine: null,
      occasion: 'none',
      occasionOther: null,
      givingType: 'sadaqah',
      onBehalf: 'self',
      onBehalfName: null,
      note: null,
      source: 'manual',
    });
    expect(confirmAmount).toBe(false);
  });

  it('builds an overseas gift in the chosen country and currency', () => {
    const draft = chooseCountry(changeWhere(valid(), 'overseas'), 'MY');
    const { donation } = accepted({ ...draft, amountText: '20' });
    expect(donation.countryCode).toBe('MY');
    expect(donation.currency).toBe('MYR');
    expect(donation.amountMinor).toBe(2000);
  });

  it('trims text and keeps a mosque name', () => {
    const draft = changeCategory(valid({ note: '  for the roof  ' }), 'mosque');
    const { donation } = accepted({ ...draft, recipientName: '  Masjid Sultan ' });
    expect(donation.recipientName).toBe('Masjid Sultan');
    expect(donation.note).toBe('for the roof');
    expect(donation.relationship).toBeNull();
    expect(donation.occasion).toBe('friday_prayer');
  });

  it('keeps the optional name of an individual', () => {
    expect(accepted(valid({ recipientName: 'Aisha' })).donation.recipientName).toBe('Aisha');
  });

  it('keeps who it was given on behalf of, and the other occasion text', () => {
    const { donation } = accepted(
      valid({
        onBehalf: 'other',
        onBehalfName: ' Father ',
        occasion: 'other',
        occasionOther: ' Wedding ',
      }),
    );
    expect(donation.onBehalf).toBe('other');
    expect(donation.onBehalfName).toBe('Father');
    expect(donation.occasionOther).toBe('Wedding');
  });

  it('drops text typed for choices that are no longer selected', () => {
    const { donation } = accepted(valid({ onBehalfName: 'Father', occasionOther: 'Wedding' }));
    expect(donation.onBehalfName).toBeNull();
    expect(donation.occasionOther).toBeNull();
  });
});

describe('R-REL relationship side and line', () => {
  it('records side and line only where they apply (R-REL-02, R-REL-03)', () => {
    const { donation } = accepted(
      valid({ relationship: 'uncle', side: 'spouse', line: 'maternal' }),
      married,
    );
    expect(donation.relationshipSide).toBe('spouse');
    expect(donation.relationshipLine).toBe('maternal');
  });

  it('defaults to my side and paternal when none was chosen', () => {
    const { donation } = accepted(valid({ relationship: 'uncle' }), married);
    expect(donation.relationshipSide).toBe('mine');
    expect(donation.relationshipLine).toBe('paternal');
  });

  it('ignores the side for a single person, and the line for a relative without one', () => {
    const single1 = accepted(valid({ relationship: 'uncle', side: 'spouse' })).donation;
    expect(single1.relationshipSide).toBeNull();
    const friend = accepted(valid({ side: 'spouse', line: 'maternal' }), married).donation;
    expect(friend.relationshipSide).toBeNull();
    expect(friend.relationshipLine).toBeNull();
  });
});

describe('R-MON-5 sanity confirmation', () => {
  it('asks to confirm an amount above 1,000,000', () => {
    expect(accepted(valid({ amountText: '1000000.01' })).confirmAmount).toBe(true);
    expect(accepted(valid({ amountText: '1000000' })).confirmAmount).toBe(false);
  });
});

describe('spec 10.1 validation messages', () => {
  it('requires an amount, whether empty or zero', () => {
    expect(rejected(valid({ amountText: '  ' })).amount).toBe('amount_required');
    expect(rejected(valid({ amountText: '0' })).amount).toBe('amount_required');
  });

  it('rejects an amount that is not a number or has too many decimals', () => {
    expect(rejected(valid({ amountText: 'abc' })).amount).toBe('amount_invalid');
    expect(rejected(valid({ amountText: '1.999' })).amount).toBe('amount_invalid');
  });

  it('requires the country and currency overseas', () => {
    const errors = rejected(changeWhere(valid(), 'overseas'));
    expect(errors.country).toBe('country_required');
    expect(errors.currency).toBe('currency_required');
  });

  it('does not judge the amount while the currency is missing', () => {
    expect(
      rejected({ ...changeWhere(valid(), 'overseas'), amountText: '5' }).amount,
    ).toBeUndefined();
  });

  it('requires a relationship for an individual', () => {
    expect(rejected(valid({ relationship: null })).relationship).toBe('relationship_required');
  });

  it('requires a mosque or charity name', () => {
    expect(rejected(changeCategory(valid(), 'mosque')).recipient).toBe('mosque_required');
    expect(rejected(changeCategory(valid(), 'charity')).recipient).toBe('charity_required');
    const blank = { ...changeCategory(valid(), 'charity'), recipientName: '   ' };
    expect(rejected(blank).recipient).toBe('charity_required');
  });

  it('does not need a relationship for a mosque or charity', () => {
    const draft = {
      ...changeCategory(valid({ relationship: null }), 'charity'),
      recipientName: 'Red',
    };
    expect(accepted(draft).donation.relationship).toBeNull();
  });

  it('requires a name when it is on behalf of someone else', () => {
    expect(rejected(valid({ onBehalf: 'other', onBehalfName: ' ' })).onBehalf).toBe(
      'on_behalf_required',
    );
  });

  it('rejects an unreadable date and a future date', () => {
    expect(rejected(valid({ date: '2026-02-30' })).date).toBe('date_invalid');
    expect(rejected(valid({ date: '2026-12-01' })).date).toBe('date_in_future');
    expect(accepted(valid({ date: '2026-11-30' })).donation.date).toBe('2026-11-30');
    expect(accepted(valid({ date: '2026-01-01' })).donation.date).toBe('2026-01-01');
  });

  it('reports every problem at once', () => {
    const errors = rejected(
      valid({ amountText: '', relationship: null, date: '2027-01-01', onBehalf: 'other' }),
    );
    expect(Object.keys(errors).sort()).toEqual(['amount', 'date', 'onBehalf', 'relationship']);
  });
});

describe('spec 7.5 text limits', () => {
  const long = (n: number): string => 'a'.repeat(n);

  it('allows text exactly at each limit', () => {
    const individual = valid({
      recipientName: long(FIELD_LIMITS.individualName),
      occasion: 'other',
      occasionOther: long(FIELD_LIMITS.occasionOther),
      onBehalf: 'other',
      onBehalfName: long(FIELD_LIMITS.onBehalfName),
      note: long(FIELD_LIMITS.note),
    });
    accepted(individual);
    const charity = { ...changeCategory(valid(), 'charity'), recipientName: long(80) };
    accepted(charity);
  });

  it('rejects text one over each limit', () => {
    expect(rejected(valid({ recipientName: long(41) })).recipient).toBe('too_long');
    const charity = { ...changeCategory(valid(), 'charity'), recipientName: long(81) };
    expect(rejected(charity).recipient).toBe('too_long');
    expect(rejected(valid({ occasion: 'other', occasionOther: long(61) })).occasionOther).toBe(
      'too_long',
    );
    expect(rejected(valid({ onBehalf: 'other', onBehalfName: long(61) })).onBehalf).toBe(
      'too_long',
    );
    expect(rejected(valid({ note: long(121) })).note).toBe('too_long');
  });
});

describe('R-LOG-03 after saving', () => {
  it('keeps where and who it was for, and clears the rest', () => {
    const overseas = chooseCountry(changeWhere(valid(), 'overseas'), 'MY');
    const mosque = changeCategory(overseas, 'mosque');
    const filled = {
      ...mosque,
      amountText: '20',
      recipientName: 'Masjid Negara',
      note: 'for the roof',
      date: '2026-11-01',
    };
    const fresh = resetAfterSave(filled, single);
    expect(fresh).toEqual({
      ...initialDraft(single),
      where: 'overseas',
      countryCode: 'MY',
      currency: 'MYR',
      category: 'mosque',
    });
  });

  it('starts a home mosque gift on Friday prayer again', () => {
    const mosque = { ...changeCategory(valid(), 'mosque'), occasion: 'ramadan' } as DonationDraft;
    expect(resetAfterSave(mosque, single).occasion).toBe('friday_prayer');
  });
});

describe('relationships that are no longer offered', () => {
  it('asks again for Spouse once the person is single', () => {
    const draft = valid({ relationship: 'spouse' });
    expect(rejected(draft).relationship).toBe('relationship_required');
    expect(accepted(draft, married).donation.relationship).toBe('spouse');
  });
});

describe('R-LOG-05 editing starts from the saved entry', () => {
  it('gives back the same donation when it is checked again', () => {
    const original = accepted(
      valid({
        amountText: '12.50',
        category: 'individual',
        relationship: 'uncle',
        line: 'maternal',
        recipientName: 'Aisha',
        occasion: 'wedding',
        givingType: 'zakat_harta',
        onBehalf: 'other',
        onBehalfName: 'Ahmad',
        note: 'for school',
        date: '2026-11-01',
      }),
    ).donation;
    const draft = draftFromDonation(original, single);
    expect(draft).toMatchObject({
      where: 'home',
      countryCode: null,
      currency: null,
      amountText: '12.50',
      recipientName: 'Aisha',
      line: 'maternal',
      date: '2026-11-01',
    });
    expect(accepted(draft).donation).toEqual(original);
  });

  it('fills empty text for the fields a donation leaves out', () => {
    const original = accepted(valid()).donation;
    expect(draftFromDonation(original, single)).toMatchObject({
      recipientName: '',
      occasionOther: '',
      onBehalfName: '',
      note: '',
    });
  });

  it('shows a mosque gift with its name and an "other" occasion with its text', () => {
    const original = accepted(
      valid({
        category: 'mosque',
        relationship: null,
        recipientName: 'Masjid Sultan',
        occasion: 'other',
        occasionOther: 'Flood relief',
      }),
    ).donation;
    const draft = draftFromDonation(original, single);
    expect(draft).toMatchObject({ category: 'mosque', occasionOther: 'Flood relief' });
    expect(accepted(draft).donation).toEqual(original);
  });

  it('shows an overseas gift as overseas, with its own country and currency', () => {
    const original = accepted(
      valid({ where: 'overseas', countryCode: 'SA', currency: 'SAR', amountText: '50' }),
    ).donation;
    const draft = draftFromDonation(original, single);
    expect(draft).toMatchObject({
      where: 'overseas',
      countryCode: 'SA',
      currency: 'SAR',
      amountText: '50',
    });
    expect(accepted(draft).donation).toEqual(original);
  });

  it('shows an old home gift as overseas after the home country changes', () => {
    const original = accepted(valid({ amountText: '10' })).donation;
    const afterMove: FormContext = {
      ...single,
      home: { homeCountry: 'MY', homeCurrency: 'MYR' },
    };
    const draft = draftFromDonation(original, afterMove);
    expect(draft).toMatchObject({ where: 'overseas', countryCode: 'SG', currency: 'SGD' });
    expect(accepted(draft, afterMove).donation).toEqual(original);
  });

  it('keeps the home country but not the currency when only the currency changed', () => {
    const original = accepted(valid({ amountText: '10' })).donation;
    const draft = draftFromDonation(original, {
      ...single,
      home: { homeCountry: 'SG', homeCurrency: 'USD' },
    });
    expect(draft).toMatchObject({ where: 'overseas', countryCode: 'SG', currency: 'SGD' });
  });
});
