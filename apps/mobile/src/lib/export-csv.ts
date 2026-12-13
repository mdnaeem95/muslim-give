import { findCountry, majorText, relationshipLabel } from '@muslim-give/domain';
import type { ExportDonation } from '@muslim-give/local-db';
import { relationshipText, type CopyKey, type Say } from './log-view';

/** A spreadsheet runs a cell that starts with one of these as a formula (R-EXP-03). */
const FORMULA_STARTS = ['=', '+', '-', '@', '\t', '\r'];

/**
 * One CSV cell (R-EXP-03): a cell that could run as a formula gets an apostrophe in front, then
 * a cell with a comma, quote or line break is quoted with its quotes doubled (RFC 4180).
 */
export function csvCell(value: string): string {
  const safe = FORMULA_STARTS.includes(value.charAt(0)) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The byte-order mark that makes Excel read the file as UTF-8, so Malay and Arabic names show. */
export const CSV_BOM = '﻿';

/** A whole CSV file: the byte-order mark, then rows of cells with CRLF line ends (R-EXP-03). */
export function csvDocument(rows: readonly (readonly string[])[]): string {
  return CSV_BOM + rows.map((row) => row.map(csvCell).join(',') + '\r\n').join('');
}

const COLUMNS: readonly CopyKey[] = [
  'export.col.date',
  'export.col.amount',
  'export.col.currency',
  'export.col.country',
  'export.col.overseas',
  'export.col.givenTo',
  'export.col.recipient',
  'export.col.relationship',
  'export.col.occasion',
  'export.col.givingType',
  'export.col.onBehalf',
  'export.col.note',
  'export.col.source',
  'export.col.monthly',
  'export.col.eidPlan',
  'export.col.receipts',
];

/**
 * `donations.csv` (R-EXP-02): one row per live donation, oldest first, with readable labels
 * instead of codes. The amount is plain decimal text so a spreadsheet can total it.
 */
export function donationsCsv(
  donations: readonly ExportDonation[],
  homeCountryCode: string,
  say: Say,
): string {
  const yesNo = (value: boolean): string => say(value ? 'export.yes' : 'export.no');
  const rows = donations.map((donation) => {
    const who = say(`onBehalf.${donation.onBehalf}`);
    return [
      donation.date,
      majorText(donation.amountMinor, donation.currency),
      donation.currency,
      findCountry(donation.countryCode)?.name ?? donation.countryCode,
      yesNo(donation.countryCode !== homeCountryCode),
      say(`log.category.${donation.category}`),
      donation.recipientName ?? '',
      donation.relationship === null
        ? ''
        : relationshipText(
            relationshipLabel(
              donation.relationship,
              donation.relationshipSide,
              donation.relationshipLine,
            ),
            say,
          ),
      donation.occasion === 'none'
        ? ''
        : (donation.occasionOther ?? say(`occasion.${donation.occasion}`)),
      say(`givingType.${donation.givingType}`),
      donation.onBehalf === 'self' || donation.onBehalfName === null
        ? who
        : `${who} (${donation.onBehalfName})`,
      donation.note ?? '',
      say(`export.source.${donation.source}`),
      yesNo(donation.monthly),
      yesNo(donation.eidPlan),
      String(donation.receipts),
    ];
  });
  return csvDocument([COLUMNS.map((column) => say(column)), ...rows]);
}
