import {
  activeRules,
  monthlyGivingTotals,
  parseMajor,
  type CivilDate,
  type MonthKey,
} from '@muslim-give/domain';
import type { StoredDonation, StoredRule } from '@muslim-give/local-db';
import { monthNameKey, type Tell } from './dashboard-view';
import { formatCivilDate } from './format';
import { describeDonation, type CopyKey } from './log-view';
import { formatMinor, spokenMinor } from './money-format';

/** R-REC-04: what the toast says after automatic months were added; nothing when none were. */
export function monthlyAddedMessage(logged: number, tell: Tell): string | null {
  if (logged === 0) return null;
  const key: CopyKey = logged === 1 ? 'monthly.added.one' : 'monthly.added.other';
  return tell(key, { count: logged });
}

/** "March 2027", for "Started in". */
export const monthYearText = (month: MonthKey, tell: Tell): string =>
  `${tell(monthNameKey(`${month}-01` as CivilDate))} ${month.slice(0, 4)}`;

/** "Day 15", and "Day 31 or last day" for 29 to 31 (spec 10.1). */
export const dayText = (day: number, tell: Tell): string =>
  tell(day >= 29 ? 'monthly.day.last' : 'monthly.day.value', { day });

/** R-REC-05: the back-fill question shown once at setup. */
export function backfillQuestion(
  startMonth: MonthKey,
  months: number,
  tell: Tell,
): { readonly title: string; readonly message: string } {
  const key: CopyKey =
    months === 1 ? 'monthly.backfill.message.one' : 'monthly.backfill.message.other';
  return {
    title: tell('monthly.backfill.title'),
    message: tell(key, { month: monthYearText(startMonth, tell), count: months }),
  };
}

/** R-REC-05: "Monthly giving set up. {n} months added to your log." or "… First entry on {date}." */
export function setupMessage(
  saved: { readonly logged: number; readonly pending: number; readonly firstDate: CivilDate },
  tell: Tell,
): string {
  if (saved.logged > 0) {
    const key: CopyKey =
      saved.logged === 1 ? 'monthly.setup.added.one' : 'monthly.setup.added.other';
    return tell(key, { count: saved.logged });
  }
  if (saved.pending > 0) {
    const key: CopyKey =
      saved.pending === 1 ? 'monthly.setup.pending.one' : 'monthly.setup.pending.other';
    return tell(key, { count: saved.pending });
  }
  return tell('monthly.setup.first', { date: formatCivilDate(saved.firstDate) });
}

/** R-REC-06: "Did your S$50 to Masjid Sultan go out on 15 Jan 2027?" */
export function confirmQuestion(donation: StoredDonation, tell: Tell): string {
  return tell('monthly.confirm.question', {
    amount: formatMinor(donation.amountMinor, donation.currency),
    recipient: describeDonation(donation, tell).title,
    date: formatCivilDate(donation.date),
  });
}

/** The spoken form of the question, so amounts are read as money (spec 6.5). */
export function confirmSpoken(donation: StoredDonation, tell: Tell): string {
  return tell('monthly.confirm.question', {
    amount: spokenMinor(donation.amountMinor, donation.currency),
    recipient: describeDonation(donation, tell).title,
    date: formatCivilDate(donation.date),
  });
}

/** One monthly rule as the Monthly giving card shows it (R-REC-10). */
export interface RuleRow {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly detailSpoken: string;
  readonly status: StoredRule['status'];
  readonly amountMinor: number;
  readonly currency: string;
}

export function ruleRows(rules: readonly StoredRule[], today: CivilDate, tell: Tell): RuleRow[] {
  return rules
    .filter((rule) => rule.status !== 'stopped')
    .map((rule) => {
      const title = describeDonation({ ...rule, date: today, source: 'recurring' }, tell).title;
      const parts = (amount: string): string => {
        const base = tell('monthly.list.detail', {
          amount,
          day: dayText(rule.dayOfMonth, tell),
          mode: tell(rule.mode === 'auto' ? 'monthly.mode.auto' : 'monthly.mode.confirm'),
        });
        return rule.status === 'paused' ? `${base} · ${tell('monthly.list.paused')}` : base;
      };
      return {
        id: rule.id,
        title,
        detail: parts(formatMinor(rule.amountMinor, rule.currency)),
        detailSpoken: parts(spokenMinor(rule.amountMinor, rule.currency)),
        status: rule.status,
        amountMinor: rule.amountMinor,
        currency: rule.currency,
      };
    });
}

/** R-REC-10: "Every month: S$150.00 + MYR 20.00", home currency first; null with no active rule. */
export function monthlyTotalText(
  rules: readonly StoredRule[],
  homeCurrency: string,
  tell: Tell,
): string | null {
  const totals = monthlyGivingTotals(rules);
  if (totals.length === 0) return null;
  const ordered = [
    ...totals.filter((total) => total.currency === homeCurrency),
    ...totals.filter((total) => total.currency !== homeCurrency),
  ];
  return tell('monthly.list.total', {
    amounts: ordered.map((total) => formatMinor(total.amountMinor, total.currency)).join(' + '),
  });
}

/** R-BUD-04: how much of the budget active home-currency rules already commit; null when none. */
export function committedLine(
  rules: readonly StoredRule[],
  budgetMinor: number,
  homeCurrency: string,
  tell: Tell,
): string | null {
  const committed = activeRules(rules)
    .filter((rule) => rule.currency === homeCurrency)
    .reduce((sum, rule) => sum + rule.amountMinor, 0);
  if (committed === 0) return null;
  const amount = formatMinor(committed, homeCurrency);
  if (budgetMinor <= 0) return tell('budget.committed.nobudget', { amount });
  return tell('budget.committed', { amount, pct: Math.round((committed * 100) / budgetMinor) });
}

/** The new monthly amount typed on the card: positive, in the rule's currency, or null. */
export function parseRuleAmount(text: string, currency: string): number | null {
  const parsed = parseMajor(text, currency);
  return parsed.ok ? parsed.value.amountMinor : null;
}

/** R-REC-09: "Now S$80.00 a month from next time". */
export const amountChangedMessage = (amountMinor: number, currency: string, tell: Tell): string =>
  tell('monthly.amount.toast', { amount: formatMinor(amountMinor, currency) });
