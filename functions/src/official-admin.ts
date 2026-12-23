/**
 * Spec 10.9, 11.4, 12.6, 12.7: staff publish the month starts a country's authority announces,
 * only through these functions. They check what is sent against the calculated calendar (a start
 * more than two days from the calculated one needs a written reason, and more than five days is
 * refused because the phones would not use it), keep every version, and write the audit entry.
 *
 * Decision D-07, as the one person who runs the app: the same two steps as the reference lists. A
 * draft is entered, and it is published as a separate step after a waiting period and a checklist.
 */
import {
  isRecord,
  refuse,
  staff,
  guarded,
  type Caller,
  type ReferenceOutcome,
} from './reference-admin.js';
import {
  UMALQURA_FIRST_EPOCH_DAY,
  UMALQURA_FIRST_YEAR,
  UMALQURA_LAST_YEAR,
  UMALQURA_MONTH_LENGTHS,
} from './umalqura-data.js';

/** `SG_1448`: the country (two capital letters), an underscore and the Hijri year. */
export const OFFICIAL_KEY_PATTERN = /^[A-Z]{2}_[0-9]{4}$/;

/** A start this far or less from the calculated one needs no reason. */
export const GUARD_DAYS = 2;

/** A start further than this is refused whatever the reason: the phones would not use it. Mirrors `OFFICIAL_SANITY_DAYS` in the domain package. */
export const REFUSE_DAYS = 5;

export const REASON_LIMIT = 200;

/** How long a draft waits before it can be published. */
export const REVIEW_WAIT_MS = 15 * 60 * 1000;

/** Every point the reviewer must confirm to publish. */
export const OFFICIAL_CHECKLIST = [
  'dates-checked-against-announcement',
  'country-and-year-checked',
  'source-recorded',
] as const;

/** Hijri month number (as text, "1" to "12") to the date it begins, as `YYYY-MM-DD`. */
export type MonthStarts = Readonly<Record<string, string>>;

export interface PublishedDates {
  readonly version: number;
  readonly monthStarts: MonthStarts;
}

export interface DatesDraft {
  readonly monthStarts: unknown;
  readonly source: unknown;
  readonly overrideReason: unknown;
  readonly enteredBy: string;
  readonly enteredAtMillis: number;
}

export interface DatesHistory {
  readonly monthStarts: MonthStarts;
  readonly source: string;
}

/** One change to a document, written together with its history and audit entry. */
export interface DatesCommit {
  readonly key: string;
  /** The version the change was made against; null when nothing was ever published. */
  readonly expectedVersion: number | null;
  readonly version: number;
  readonly monthStarts: MonthStarts;
  readonly source: string;
  readonly overrideReason: string | null;
  readonly event: 'publish' | 'rollback';
  /** The version whose dates were put back, for a rollback. */
  readonly fromVersion: number | null;
  /** A one-way hash of the staff member's ID, never the ID itself. */
  readonly actor: string;
  /** For a publish: a hash of who entered the draft. */
  readonly draftBy: string | null;
  readonly nowMillis: number;
}

export interface OfficialAdminPorts {
  readonly readPublished: (key: string) => Promise<PublishedDates | null>;
  readonly readDraft: (key: string) => Promise<DatesDraft | null>;
  readonly writeDraft: (key: string, draft: DatesDraft) => Promise<void>;
  readonly readHistory: (key: string, version: number) => Promise<DatesHistory | null>;
  /**
   * In one transaction: checks the document is still at `expectedVersion`, writes
   * `officialDates/{key}`, the history copy, `config/app.officialDatesVersions`, the audit entry,
   * and removes the draft. Answers false, writing nothing, when the document has moved on.
   */
  readonly commit: (change: DatesCommit) => Promise<boolean>;
  readonly hash: (uid: string) => string;
}

const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Whole days since 1970-01-01 for a real `YYYY-MM-DD` date, or null. No `Date`, no time zones. */
export function epochDayOf(text: string): number | null {
  const match = DATE.exec(text);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The calculated (Umm al-Qura) first day of a Hijri month, as days since 1970-01-01. The year must be inside the table (`keyYear` sees to that). */
export function calculatedStart(year: number, month: number): number {
  const before = (year - UMALQURA_FIRST_YEAR) * 12 + month - 1;
  let day = UMALQURA_FIRST_EPOCH_DAY;
  for (let i = 0; i < before; i += 1) day += UMALQURA_MONTH_LENGTHS.charAt(i) === '1' ? 30 : 29;
  return day;
}

/** The year in a key, or null when the key is not a document the app reads. */
export function keyYear(data: unknown): { readonly key: string; readonly year: number } | null {
  if (!isRecord(data)) return null;
  const { key } = data;
  if (typeof key !== 'string' || !OFFICIAL_KEY_PATTERN.test(key)) return null;
  const year = Number(key.slice(3));
  return year < UMALQURA_FIRST_YEAR || year > UMALQURA_LAST_YEAR ? null : { key, year };
}

/** A reason or source text, trimmed; null when it is not text, is empty or is over the limit. */
function cleanText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed === '' || trimmed.length > REASON_LIMIT ? null : trimmed;
}

export interface CheckedDates {
  readonly monthStarts: MonthStarts;
  readonly source: string;
  readonly overrideReason: string | null;
}

/** The month starts, source and reason as they will be kept, or the reason they were refused. */
export function checkDates(
  year: number,
  rawStarts: unknown,
  rawSource: unknown,
  rawReason: unknown,
): CheckedDates | string {
  const source = cleanText(rawSource);
  if (source === null) return 'source';
  const hasReason = rawReason !== undefined && rawReason !== null && rawReason !== '';
  const reason = hasReason ? cleanText(rawReason) : null;
  if (hasReason && reason === null) return 'override-reason';
  if (!isRecord(rawStarts)) return 'starts-not-a-map';
  const months = Object.keys(rawStarts);
  if (months.length === 0) return 'no-starts';
  const starts: Record<string, string> = {};
  const days = new Map<number, number>();
  let needsReason = false;
  for (const name of months) {
    const month = Number(name);
    if (!Number.isInteger(month) || month < 1 || month > 12 || String(month) !== name) {
      return 'month-number';
    }
    const value = rawStarts[name];
    const day = typeof value === 'string' ? epochDayOf(value) : null;
    if (typeof value !== 'string' || day === null) return 'date';
    const off = Math.abs(day - calculatedStart(year, month));
    if (off > REFUSE_DAYS) return 'start-too-far';
    if (off > GUARD_DAYS) needsReason = true;
    starts[name] = value;
    days.set(month, day);
  }
  for (const [month, day] of days) {
    const next = days.get(month + 1);
    if (next !== undefined && next - day !== 29 && next - day !== 30) return 'month-length';
  }
  if (needsReason && reason === null) return 'needs-reason';
  return { monthStarts: starts, source, overrideReason: reason };
}

/** A published month stays in the document: a wrong one is put right by changing it or rolling back. */
function dropsAMonth(published: PublishedDates | null, starts: MonthStarts): boolean {
  if (published === null) return false;
  return Object.keys(published.monthStarts).some((month) => !(month in starts));
}

/** The first version is 1: unlike the lists, there is no bundled copy. */
const nextVersion = (published: PublishedDates | null): number =>
  published === null ? 1 : published.version + 1;

/** An editor or reviewer saves the month starts for a country and Hijri year as a draft. */
export function saveOfficialDraft(
  ports: OfficialAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['editor', 'reviewer']);
    if ('ok' in who) return who;
    const found = keyYear(data);
    if (found === null) return refuse('invalid-argument', 'official-key');
    const body = data as Record<string, unknown>;
    const checked = checkDates(found.year, body.monthStarts, body.source, body.overrideReason);
    if (typeof checked === 'string') return refuse('invalid-argument', checked);
    if (dropsAMonth(await ports.readPublished(found.key), checked.monthStarts)) {
      return refuse('failed-precondition', 'month-removed');
    }
    await ports.writeDraft(found.key, {
      monthStarts: checked.monthStarts,
      source: checked.source,
      overrideReason: checked.overrideReason,
      enteredBy: ports.hash(who.uid),
      enteredAtMillis: nowMillis,
    });
    return { ok: true, version: null };
  });
}

/**
 * A reviewer publishes the draft: it must exist, be at least `REVIEW_WAIT_MS` old, still pass every
 * check, keep every month already published, and every point of the checklist must be confirmed.
 */
export function publishOfficialDates(
  ports: OfficialAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['reviewer']);
    if ('ok' in who) return who;
    const found = keyYear(data);
    if (found === null) return refuse('invalid-argument', 'official-key');
    const { confirmations } = data as Record<string, unknown>;
    const confirmed = Array.isArray(confirmations) ? (confirmations as unknown[]) : [];
    if (!OFFICIAL_CHECKLIST.every((point) => confirmed.includes(point))) {
      return refuse('invalid-argument', 'checklist');
    }
    const draft = await ports.readDraft(found.key);
    if (draft === null) return refuse('failed-precondition', 'no-draft');
    if (nowMillis - draft.enteredAtMillis < REVIEW_WAIT_MS) {
      return refuse('failed-precondition', 'too-early');
    }
    const checked = checkDates(found.year, draft.monthStarts, draft.source, draft.overrideReason);
    if (typeof checked === 'string') return refuse('failed-precondition', 'draft-invalid');
    const published = await ports.readPublished(found.key);
    if (dropsAMonth(published, checked.monthStarts)) {
      return refuse('failed-precondition', 'month-removed');
    }
    const version = nextVersion(published);
    const done = await ports.commit({
      key: found.key,
      expectedVersion: published === null ? null : published.version,
      version,
      monthStarts: checked.monthStarts,
      source: checked.source,
      overrideReason: checked.overrideReason,
      event: 'publish',
      fromVersion: null,
      actor: ports.hash(who.uid),
      draftBy: draft.enteredBy,
      nowMillis,
    });
    return done ? { ok: true, version } : refuse('aborted', 'dates-changed');
  });
}

/**
 * A reviewer puts an earlier version's dates back. It is published as a new, higher version (the
 * phones only take a newer one), so it needs no draft and no wait: it is the way out of a wrong
 * announcement. Only versions published through `publishOfficialDates` can be put back.
 */
export function rollbackOfficialDates(
  ports: OfficialAdminPorts,
  caller: Caller | null,
  nowMillis: number,
  data: unknown,
): Promise<ReferenceOutcome> {
  return guarded(async () => {
    const who = staff(caller, ['reviewer']);
    if ('ok' in who) return who;
    const found = keyYear(data);
    if (found === null) return refuse('invalid-argument', 'official-key');
    const { toVersion } = data as Record<string, unknown>;
    if (typeof toVersion !== 'number' || !Number.isInteger(toVersion) || toVersion < 1) {
      return refuse('invalid-argument', 'to-version');
    }
    const published = await ports.readPublished(found.key);
    if (published === null) return refuse('failed-precondition', 'nothing-published');
    if (toVersion >= published.version) return refuse('invalid-argument', 'to-version');
    const earlier = await ports.readHistory(found.key, toVersion);
    if (earlier === null) return refuse('failed-precondition', 'no-such-version');
    const version = nextVersion(published);
    const done = await ports.commit({
      key: found.key,
      expectedVersion: published.version,
      version,
      monthStarts: earlier.monthStarts,
      source: earlier.source,
      overrideReason: null,
      event: 'rollback',
      fromVersion: toVersion,
      actor: ports.hash(who.uid),
      draftBy: null,
      nowMillis,
    });
    return done ? { ok: true, version } : refuse('aborted', 'dates-changed');
  });
}
