import {
  budgetStatus,
  isBudgetPaused,
  monthKeyOf,
  monthlyBudgetSpendMinor,
  MAX_SHARE_STEPS,
  parseMajor,
  suggestedBudgetMinor,
  exponentOf,
  type BudgetLevel,
  type BudgetStatus,
  type CivilDate,
  type DashboardEntry,
  type HomeContext,
} from '@muslim-give/domain';
import type { StoredBudget } from '@muslim-give/local-db';
import type { Tell } from './dashboard-view';
import type { CopyKey } from './log-view';
import { formatMinor } from './money-format';
import type { ToastTone } from './toast';

/** What the Budget tab shows for this month (R-BUD-01 to R-BUD-03, R-BUD-06). */
export interface BudgetView {
  /** The budget that counts: 0 when there is none, or when it is paused in another currency. */
  readonly budgetMinor: number;
  readonly spentMinor: number;
  readonly paused: boolean;
  readonly status: BudgetStatus;
}

export function buildBudgetView(
  entries: readonly DashboardEntry[],
  budget: StoredBudget | null,
  home: HomeContext,
  today: CivilDate,
): BudgetView {
  const spentMinor = monthlyBudgetSpendMinor(entries, home, monthKeyOf(today));
  const hasBudget = budget !== null && budget.monthlyAmountMinor > 0;
  const paused = hasBudget && isBudgetPaused(budget.currency, home.homeCurrency);
  const budgetMinor = hasBudget && !paused ? budget.monthlyAmountMinor : 0;
  return { budgetMinor, spentMinor, paused, status: budgetStatus(spentMinor, budgetMinor) };
}

const MESSAGE_KEYS = {
  none: 'budget.message.none',
  ok: 'budget.message.ok',
  near: 'budget.message.near',
  done: 'budget.message.done',
  over: 'budget.message.over',
} as const satisfies Readonly<Record<BudgetLevel, CopyKey>>;

/** The sentence under the meter (R-BUD-03), in the home currency. */
export function budgetMessage(view: BudgetView, currency: string, tell: Tell): string {
  return tell(MESSAGE_KEYS[view.status.level], {
    left: formatMinor(view.status.leftMinor, currency),
    excess: formatMinor(view.status.excessMinor, currency),
    budget: formatMinor(view.budgetMinor, currency),
    pct: view.status.usedPercent,
  });
}

/** An amount as the Budget field shows it: "200" or "200.50", without symbol or separators. */
export function amountFieldText(amountMinor: number, currency: string): string {
  const exponent = exponentOf(currency);
  const unit = 10 ** exponent;
  const fraction = amountMinor % unit;
  const whole = (amountMinor - fraction) / unit;
  return fraction === 0
    ? String(whole)
    : `${String(whole)}.${String(fraction).padStart(exponent, '0')}`;
}

/** The typed budget in minor units: empty means 0 (no budget); null when it is not an amount. */
export function parseBudgetText(text: string, currency: string): number | null {
  if (text.trim() === '') return 0;
  const parsed = parseMajor(text, currency);
  return parsed.ok ? parsed.value.amountMinor : null;
}

/** Share steps for the quick chips: 0, 2.5, 5, 10, 15 and 20 percent (R-BUD-05). */
export const SHARE_PRESET_STEPS = [0, 5, 10, 20, 30, 40] as const;

/** "2.5" for 5 steps, "5" for 10: one decimal only when it is needed. */
export function sharePercentText(steps: number): string {
  return steps % 2 === 0 ? String(steps / 2) : (steps / 2).toFixed(1);
}

/** Moves the share by whole half-percent steps, kept between 0 and 20 percent. */
export function moveShare(steps: number, delta: number): number {
  return Math.min(MAX_SHARE_STEPS, Math.max(0, steps + delta));
}

/** The calculator's suggestion in minor units, or null while the income is empty or not an amount. */
export function suggestedBudget(
  incomeText: string,
  shareSteps: number,
  currency: string,
): number | null {
  if (incomeText.trim() === '') return null;
  const income = parseMajor(incomeText, currency);
  if (!income.ok) return null;
  const suggestion = suggestedBudgetMinor(income.value.amountMinor, shareSteps, currency);
  return suggestion.ok ? suggestion.value : null;
}

/** The Log save toast (R-LOG-01): thanks, plus where this month's budget now stands when it matters. */
export function savedToast(
  amount: string,
  before: BudgetView,
  after: BudgetView,
  currency: string,
  tell: Tell,
): { readonly message: string; readonly tone: ToastTone } {
  // Only a gift that counts towards this month's budget can change what the toast says.
  const counted = after.budgetMinor > 0 && after.spentMinor > before.spentMinor;
  const level = after.status.level;
  const crossed = before.status.level === 'ok' || before.status.level === 'none';
  if (counted && level === 'over') {
    const excess = formatMinor(after.status.excessMinor, currency);
    return { message: tell('log.saved.over', { amount, excess }), tone: 'over' };
  }
  if (counted && level === 'near' && crossed) {
    return {
      message: tell('log.saved.near', { amount, pct: after.status.usedPercent }),
      tone: 'near',
    };
  }
  if (counted && level === 'done' && before.status.level !== 'done') {
    return { message: tell('log.saved.done', { amount }), tone: 'default' };
  }
  return { message: tell('log.saved', { amount }), tone: 'default' };
}

/**
 * The live hint under the Log amount (R-LOG-02): what is left of this month's budget, or how far
 * over this gift takes it. Gifts that do not count (another currency or country, or dated outside
 * this month) get no hint, except that another currency says it is kept apart. No budget, no hint.
 */
export function liveBudgetHint(input: {
  readonly view: BudgetView;
  readonly amountText: string;
  readonly currency: string;
  /** True for a home-currency gift in the home country; only those count towards the budget. */
  readonly countsTowardsBudget: boolean;
  readonly date: string;
  readonly today: CivilDate;
  readonly tell: Tell;
}): string | null {
  const { view, currency, tell } = input;
  if (view.budgetMinor === 0) return null;
  if (!input.countsTowardsBudget) return tell('log.hint.other', { currency });
  if (input.date.slice(0, 7) !== input.today.slice(0, 7)) return null;
  const typed = parseMajor(input.amountText, currency);
  const amountMinor = typed.ok ? typed.value.amountMinor : 0;
  const status = budgetStatus(view.spentMinor + amountMinor, view.budgetMinor);
  if (status.level === 'over') {
    return tell('log.hint.over', { excess: formatMinor(status.excessMinor, currency) });
  }
  const left = formatMinor(status.leftMinor, currency);
  return tell(amountMinor === 0 ? 'log.hint.left' : 'log.hint.after', { left });
}
