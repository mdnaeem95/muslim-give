import { currencyName, exponentOf } from '@muslim-give/domain';
import { currencyPrefix } from './amount-input';

/** The amount with its decimals and thousands separators, no currency: 1250 SGD cents is "12.50". */
function plainAmount(amountMinor: number, currency: string): string {
  const exponent = exponentOf(currency);
  const unit = 10 ** exponent;
  // Integer arithmetic only, so a large safe integer never picks up floating-point noise.
  const fraction = amountMinor % unit;
  const whole = String((amountMinor - fraction) / unit).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return exponent === 0 ? whole : `${whole}.${String(fraction).padStart(exponent, '0')}`;
}

/**
 * "S$12.50", "RM5.00", "SAR 50.00" (spec 6.7): the prototype's symbol where there is one, else the
 * ISO code and a space.
 */
export function formatMinor(amountMinor: number, currency: string): string {
  const prefix = currencyPrefix(currency);
  const gap = prefix === currency ? ' ' : '';
  return `${prefix}${gap}${plainAmount(amountMinor, currency)}`;
}

/** What a screen reader says: "12.50 Singapore dollars", never the symbol (spec 6.6). */
export function spokenMinor(amountMinor: number, currency: string): string {
  return `${plainAmount(amountMinor, currency)} ${currencyName(currency)}`;
}
