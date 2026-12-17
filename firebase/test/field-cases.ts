import type { Doc } from './samples.js';

/**
 * What the rules must say about each field of a synced record, on top of the cases in
 * `samples.ts` (spec 12.3, 17: every allow and deny path has a test).
 */
export interface FieldCases {
  /** Fields the record must have: leaving any one out must be refused. */
  readonly required: readonly string[];
  /** Fields the record may leave out: leaving all of them out must be accepted. */
  readonly optional: readonly string[];
  /** Changes that each make a valid record invalid, with what is wrong. */
  readonly invalid: readonly (readonly [string, Doc])[];
  /** Changes that stay valid because they are exactly at a limit or another allowed value. */
  readonly valid: readonly (readonly [string, Doc])[];
}

const text = (length: number): string => 'x'.repeat(length);

/** The sync columns every record carries; the same limits apply to each collection. */
export const META_CASES: Pick<FieldCases, 'invalid' | 'valid'> = {
  invalid: [
    ['hlc over 64', { _hlc: text(65) }],
    ['device id that is not text', { _deviceId: 5 }],
    ['empty device id', { _deviceId: '' }],
    ['device id over 64', { _deviceId: text(65) }],
    ['schema 0', { _schema: 0 }],
    ['schema 1001', { _schema: 1001 }],
    ['schema that is not a whole number', { _schema: 1.5 }],
    ['created time over 40', { createdAt: text(41) }],
    ['created time that is not text', { createdAt: 5 }],
    ['updated time over 40', { updatedAt: text(41) }],
    ['updated time that is not text', { updatedAt: 5 }],
  ],
  valid: [
    ['hlc of exactly 64', { _hlc: text(64) }],
    ['device id of exactly 64', { _deviceId: text(64) }],
    ['schema 1000', { _schema: 1000 }],
    ['times of exactly 40', { createdAt: text(40), updatedAt: text(40) }],
  ],
};

const RECIPIENT_INVALID: FieldCases['invalid'] = [
  ['unknown category', { category: 'bank' }],
  ['unknown relationship', { relationship: 'boss' }],
  ['unknown relationship side', { relationshipSide: 'both' }],
  ['unknown relationship line', { relationshipLine: 'none' }],
  ['recipient name over 80', { recipientName: text(81) }],
  ['recipient reference over 100', { recipientRefId: text(101) }],
];

const RECIPIENT_OPTIONAL = [
  'recipientName',
  'recipientRefId',
  'relationship',
  'relationshipSide',
  'relationshipLine',
] as const;

const DESCRIPTION_INVALID: FieldCases['invalid'] = [
  ...RECIPIENT_INVALID,
  ['unknown occasion', { occasion: 'party' }],
  ['occasion text over 60', { occasionOther: text(61) }],
  ['unknown giving type', { givingType: 'gift' }],
  ['unknown on-behalf code', { onBehalf: 'cat' }],
  ['on-behalf name over 60', { onBehalfName: text(61) }],
  ['note over 120', { note: text(121) }],
];

const DESCRIPTION_OPTIONAL = [
  ...RECIPIENT_OPTIONAL,
  'occasionOther',
  'onBehalfName',
  'note',
] as const;

const DESCRIPTION_REQUIRED = ['category', 'occasion', 'givingType', 'onBehalf'] as const;

const AMOUNT_VALID: FieldCases['valid'] = [
  ['the largest safe amount', { amountMinor: 9007199254740991 }],
];

export const FIELD_CASES: Readonly<Record<string, FieldCases>> = {
  donations: {
    required: [...DESCRIPTION_REQUIRED, 'date', 'amountMinor', 'currency', 'countryCode', 'source'],
    optional: [
      ...DESCRIPTION_OPTIONAL,
      'recurringRuleId',
      'occurrenceMonth',
      'eidPlanId',
      'eidPersonId',
      'eidPacketGroup',
    ],
    invalid: [
      ...DESCRIPTION_INVALID,
      ['currency that is not text', { currency: 5 }],
      ['lower-case country', { countryCode: 'sg' }],
      ['recurring rule reference over 100', { recurringRuleId: text(101) }],
      ['Eid plan reference over 100', { eidPlanId: text(101) }],
      ['Eid person reference over 100', { eidPersonId: text(101) }],
    ],
    valid: [
      ...AMOUNT_VALID,
      ['on-behalf name of exactly 60', { onBehalfName: text(60) }],
      ['occasion text of exactly 60', { occasionOther: text(60) }],
      ['recipient reference of exactly 100', { recipientRefId: text(100) }],
      ['an Eid packet', { source: 'eid_packet', eidPacketGroup: 'elderly' }],
      ['a late parent', { onBehalf: 'late_father', onBehalfName: 'Ayah' }],
    ],
  },
  receipts: {
    required: ['donationId', 'fileName', 'mimeType', 'sizeBytes', 'sha256'],
    optional: ['width', 'height'],
    invalid: [
      ['donation reference over 100', { donationId: text(101) }],
      ['mime type over 100', { mimeType: text(101) }],
      ['size that is not a whole number', { sizeBytes: 1.5 }],
      ['size that is text', { sizeBytes: '1000' }],
      ['checksum of 63 characters', { sha256: 'a'.repeat(63) }],
      ['checksum that is not hexadecimal', { sha256: 'g'.repeat(64) }],
      ['width 0', { width: 0 }],
      ['width over 100000', { width: 100001 }],
      ['height 0', { height: 0 }],
      ['height over 100000', { height: 100001 }],
    ],
    valid: [
      ['a file of 1 byte', { sizeBytes: 1 }],
      ['file name of exactly 100', { fileName: text(100) }],
      ['width and height of exactly 100000', { width: 100000, height: 100000 }],
      ['a PDF', { mimeType: 'application/pdf', fileName: 'receipt.pdf' }],
    ],
  },
  recurringRules: {
    required: [
      ...DESCRIPTION_REQUIRED,
      'amountMinor',
      'currency',
      'countryCode',
      'dayOfMonth',
      'startMonth',
      'mode',
      'status',
      'backfillDecided',
    ],
    optional: [...DESCRIPTION_OPTIONAL, 'resumeFromMonth'],
    invalid: [
      ...DESCRIPTION_INVALID,
      ['day that is not a whole number', { dayOfMonth: 1.5 }],
      ['lower-case currency', { currency: 'sgd' }],
      ['three-letter country', { countryCode: 'SGP' }],
      ['resume month in the wrong format', { resumeFromMonth: '2027-1' }],
    ],
    valid: [
      ['day 1', { dayOfMonth: 1 }],
      ['confirm mode', { mode: 'confirm' }],
      ['a stopped rule', { status: 'stopped' }],
      ['a decided backfill', { backfillDecided: true }],
    ],
  },
  recurringOccurrences: {
    required: ['ruleId', 'month', 'dueDate', 'status', 'amountMinor', 'currency'],
    optional: ['donationId'],
    invalid: [
      ['rule reference that is not text', { ruleId: 5 }],
      ['lower-case currency', { currency: 'sgd' }],
      ['amount that is text', { amountMinor: '5000' }],
      ['donation reference over 100', { donationId: text(101) }],
    ],
    valid: [
      ['a declined occurrence', { status: 'declined' }],
      ['a skipped occurrence', { status: 'skipped' }],
      ['donation reference of exactly 100', { donationId: text(100) }],
    ],
  },
  reminders: {
    required: [
      'category',
      'label',
      'monthDay',
      'occasion',
      'lastAmountMinor',
      'lastCurrency',
      'lastDate',
    ],
    optional: [...RECIPIENT_OPTIONAL, 'sourceDonationId'],
    invalid: [
      ...RECIPIENT_INVALID,
      ['lower-case last currency', { lastCurrency: 'sgd' }],
      ['last date in the wrong format', { lastDate: '5 Mar' }],
      ['source donation reference over 100', { sourceDonationId: text(101) }],
    ],
    valid: [
      ['a leap day', { monthDay: '02-29' }],
      ['source donation reference of exactly 100', { sourceDonationId: text(100) }],
    ],
  },
  eidPlans: {
    required: ['year', 'budgetMinor', 'currency'],
    optional: [],
    invalid: [
      ['year 10000', { year: 10000 }],
      ['year that is not a whole number', { year: 2027.5 }],
      ['budget that is not a whole number', { budgetMinor: 1.5 }],
      ['budget that is text', { budgetMinor: '50000' }],
    ],
    valid: [
      ['year 1900', { year: 1900 }],
      ['year 9999', { year: 9999 }],
    ],
  },
  eidPeople: {
    required: ['planId', 'name', 'relationship', 'group', 'amountMinor'],
    optional: ['relationshipSide', 'relationshipLine', 'donationId'],
    invalid: [
      ['plan reference over 100', { planId: text(101) }],
      ['unknown relationship side', { relationshipSide: 'both' }],
      ['unknown relationship line', { relationshipLine: 'none' }],
      ['donation reference over 100', { donationId: text(101) }],
      ['amount that is not a whole number', { amountMinor: 1.5 }],
    ],
    valid: [
      ['the families group', { group: 'families' }],
      ['the others group', { group: 'others' }],
      [
        'a paternal uncle',
        { relationship: 'uncle', relationshipSide: 'mine', relationshipLine: 'paternal' },
      ],
    ],
  },
  eidPacketGroups: {
    required: ['planId', 'groupKey', 'count', 'amountEachMinor'],
    optional: [],
    invalid: [
      ['plan reference over 100', { planId: text(101) }],
      ['count that is not a whole number', { count: 1.5 }],
      ['negative amount each', { amountEachMinor: -1 }],
    ],
    valid: [
      ['no packets', { count: 0 }],
      ['no amount each', { amountEachMinor: 0 }],
      ['the elderly group', { groupKey: 'elderly' }],
    ],
  },
  'singletons/budget': {
    required: ['monthlyAmountMinor', 'currency'],
    optional: [],
    invalid: [
      ['amount that is not a whole number', { monthlyAmountMinor: 1.5 }],
      ['currency that is not text', { currency: 5 }],
      ['four-letter currency', { currency: 'SGDX' }],
    ],
    valid: [['another currency', { currency: 'MYR' }]],
  },
  'singletons/profile': {
    required: [
      'name',
      'homeCountryCode',
      'homeCurrency',
      'hijriAdjust',
      'fridayReminder',
      'welcomeSeen',
    ],
    optional: ['maritalStatus', 'fridayDismissedDate'],
    invalid: [
      ['name that is not text', { name: 5 }],
      ['Hijri adjustment of -2', { hijriAdjust: -2 }],
      ['Hijri adjustment that is not a whole number', { hijriAdjust: 0.5 }],
      ['three-letter country', { homeCountryCode: 'SGP' }],
      ['lower-case currency', { homeCurrency: 'sgd' }],
      ['welcome that is not a flag', { welcomeSeen: 'yes' }],
      ['dismissed date in the wrong format', { fridayDismissedDate: '27-11-2026' }],
    ],
    valid: [
      ['Hijri adjustment of -1', { hijriAdjust: -1 }],
      ['Hijri adjustment of 1', { hijriAdjust: 1 }],
      ['single', { maritalStatus: 'single' }],
      ['the Friday reminder on', { fridayReminder: true }],
    ],
  },
  'singletons/promptState': {
    required: ['timesAsked'],
    optional: ['lastAskedAt'],
    invalid: [
      ['asked a fraction of a time', { timesAsked: 1.5 }],
      ['asked-at time over 40', { lastAskedAt: text(41) }],
      ['asked-at time that is not text', { lastAskedAt: 5 }],
    ],
    valid: [
      ['never asked', { timesAsked: 0 }],
      ['asked-at time of exactly 40', { lastAskedAt: text(40) }],
    ],
  },
};
