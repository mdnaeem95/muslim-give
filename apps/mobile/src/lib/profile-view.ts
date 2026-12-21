import { findCountry, type MaritalStatus } from '@muslim-give/domain';
import type { Tell } from './dashboard-view';
import type { CopyKey } from './log-view';

/** The toast after the Welcome card (spec 10.12): a greeting, "All set", or the skip reminder. */
export interface WelcomeToast {
  readonly key: CopyKey;
  readonly params?: { readonly name: string };
}

export function welcomeToast(name: string, maritalStatus: MaritalStatus | null): WelcomeToast {
  if (name !== '') return { key: 'welcome.toast.name', params: { name } };
  if (maritalStatus !== null) return { key: 'welcome.toast.done' };
  return { key: 'welcome.toast.skipped' };
}

/**
 * Changing the home country also changes the home currency to that country's own, which the person
 * can then change (spec 10.12). Null for a code the app does not know, so nothing is saved.
 */
export function homeFor(
  countryCode: string,
): { readonly homeCountryCode: string; readonly homeCurrency: string } | null {
  const country = findCountry(countryCode);
  return country === null
    ? null
    : { homeCountryCode: country.code, homeCurrency: country.currency };
}

/**
 * R-CTY-03: the toast after the home country or currency changes. When a budget exists in another
 * currency it also says so, because that budget is paused until it is set again (R-BUD-06).
 */
export function homeChangeMessage(
  changed: 'country' | 'currency',
  homeCurrency: string,
  budgetCurrency: string | null,
  tell: Tell,
): string {
  const done = tell(
    changed === 'country' ? 'profile.country.changed' : 'profile.currency.changed',
    { currency: homeCurrency },
  );
  return budgetCurrency !== null && budgetCurrency !== homeCurrency
    ? `${done} ${tell('profile.country.changed.budget', { currency: homeCurrency })}`
    : done;
}
