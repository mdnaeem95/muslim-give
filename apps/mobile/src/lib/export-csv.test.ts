import type { ExportDonation } from '@muslim-give/local-db';
import { CSV_BOM, csvCell, csvDocument, donationsCsv } from './export-csv';
import type { CopyKey } from './log-view';

describe('csvCell (R-EXP-03)', () => {
  it('leaves plain text alone', () => {
    expect(csvCell('Masjid Sultan')).toBe('Masjid Sultan');
    expect(csvCell('')).toBe('');
  });

  it('quotes a cell with a comma, a quote or a line break, doubling quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"');
    expect(csvCell('one\r\ntwo')).toBe('"one\r\ntwo"');
  });

  it.each(['=SUM(A1)', '+1', '-1', '@cmd', '\tx', '\rx'])(
    'puts an apostrophe in front of %j so it cannot run as a formula',
    (value) => {
      expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
    },
  );

  it('quotes after neutralising, so a formula with a comma stays one safe cell', () => {
    expect(csvCell('=A1,B1')).toBe('"\'=A1,B1"');
  });

  it('keeps Malay and Arabic names as they are', () => {
    expect(csvCell('Nurul Aisyah binti Abdullah')).toBe('Nurul Aisyah binti Abdullah');
    expect(csvCell('عبد الله')).toBe('عبد الله');
  });
});

describe('csvDocument', () => {
  it('starts with the byte-order mark and ends every row with CRLF', () => {
    const text = csvDocument([
      ['a', 'b'],
      ['1', '2,3'],
    ]);
    expect(text).toBe(`${CSV_BOM}a,b\r\n1,"2,3"\r\n`);
  });

  it('is just the mark for no rows', () => {
    expect(csvDocument([])).toBe(CSV_BOM);
  });
});

const say = (key: CopyKey): string => key;

const donation = (over: Partial<ExportDonation> = {}): ExportDonation => ({
  id: 'a',
  date: '2027-03-05' as ExportDonation['date'],
  amountMinor: 1250,
  currency: 'SGD',
  countryCode: 'SG',
  category: 'individual',
  recipientName: 'Aisha, Jr',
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
  monthly: false,
  eidPlan: false,
  receipts: 0,
  ...over,
});

const lines = (csv: string): string[] => csv.slice(1).split('\r\n').slice(0, -1);

describe('donationsCsv (R-EXP-02)', () => {
  it('writes a header, then one readable row per donation', () => {
    const csv = donationsCsv([donation()], 'SG', say);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const [header, row] = lines(csv);
    expect(header).toBe(
      'export.col.date,export.col.amount,export.col.currency,export.col.country,export.col.overseas,export.col.givenTo,export.col.recipient,export.col.relationship,export.col.occasion,export.col.givingType,export.col.onBehalf,export.col.note,export.col.source,export.col.monthly,export.col.eidPlan,export.col.receipts',
    );
    expect(row).toBe(
      '2027-03-05,12.50,SGD,Singapore,export.no,log.category.individual,"Aisha, Jr",relationship.friends,,givingType.sadaqah,onBehalf.self,,export.source.manual,export.no,export.no,0',
    );
  });

  it('writes the amount in the currency precision', () => {
    const [, row] = lines(
      donationsCsv([donation({ amountMinor: 5000, currency: 'JPY' })], 'SG', say),
    );
    expect(row?.split(',')[1]).toBe('5000');
  });

  it('marks overseas gifts and falls back to the country code for an unknown country', () => {
    const [, row] = lines(donationsCsv([donation({ countryCode: 'ZZ' })], 'SG', say));
    expect(row?.split(',').slice(3, 5)).toEqual(['ZZ', 'export.yes']);
  });

  it('writes occasion, relationship qualifiers, on-behalf name, monthly, Eid plan and receipts', () => {
    const [, row] = lines(
      donationsCsv(
        [
          donation({
            relationship: 'uncle',
            relationshipLine: 'maternal',
            occasion: 'wedding',
            onBehalf: 'other',
            onBehalfName: 'Zainab',
            note: '=SUM(1)',
            source: 'recurring',
            monthly: true,
            eidPlan: true,
            receipts: 2,
          }),
        ],
        'SG',
        say,
      ),
    );
    expect(row).toContain('relationship.uncle (relationship.qualifier.maternal)');
    expect(row).toContain(',occasion.wedding,');
    expect(row).toContain('onBehalf.other (Zainab)');
    expect(row).toContain("'=SUM(1)");
    expect(row?.endsWith(',export.yes,export.yes,2')).toBe(true);
  });

  it('uses the typed occasion text, and names an on-behalf person only when one was typed', () => {
    const [, row] = lines(
      donationsCsv(
        [donation({ occasion: 'other', occasionOther: 'Graduation', onBehalf: 'late_father' })],
        'SG',
        say,
      ),
    );
    expect(row).toContain(',Graduation,');
    expect(row).toContain(',onBehalf.late_father,');
    expect(row).not.toContain('(');
  });

  it('leaves a cell empty when the recipient or relationship was not given', () => {
    const [, row] = lines(
      donationsCsv(
        [
          donation({
            recipientName: null,
            relationship: null,
            occasion: 'other',
            occasionOther: null,
            onBehalf: 'other',
            onBehalfName: null,
          }),
        ],
        'SG',
        say,
      ),
    );
    expect(row).toContain(
      'log.category.individual,,,occasion.other,givingType.sadaqah,onBehalf.other,,',
    );
  });

  it('is only the header when there are no donations', () => {
    expect(lines(donationsCsv([], 'SG', say))).toHaveLength(1);
  });
});
