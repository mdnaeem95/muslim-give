import { findCountry, type MaritalStatus } from '@muslim-give/domain';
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
