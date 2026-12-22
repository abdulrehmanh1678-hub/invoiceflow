// Money helpers. All amounts are kept as integers in the currency's minor unit
// (cents, paisa, ...) so that sums never drift because of floating point.

// ISO 4217 minor units. Browsers' Intl data disagrees on some codes (for example
// PKR is 0 in some ICU builds), so the standard table is used for every browser.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE_DECIMAL = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/** Currencies offered in the UI. Any ISO 4217 code also works in the math. */
export const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'PKR', 'INR', 'AED', 'SAR', 'CAD', 'AUD', 'NZD',
  'JPY', 'CNY', 'SGD', 'CHF', 'SEK', 'NOK', 'DKK', 'ZAR', 'BRL', 'MXN', 'TRY', 'KWD',
];

/** Number of decimal places the currency uses (2 for USD, 0 for JPY, 3 for KWD). */
export function currencyDigits(currency) {
  const code = String(currency || '').toUpperCase();
  if (ZERO_DECIMAL.has(code)) return 0;
  if (THREE_DECIMAL.has(code)) return 3;
  return 2;
}

/**
 * Round half away from zero ("commercial rounding"), the rule most invoices use.
 * Works on plain numbers; guards against 1.005-style representation errors.
 */
export function roundHalfAwayFromZero(value) {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  return sign * Math.floor(abs + 0.5 + 1e-9);
}

/**
 * Parse a user-typed decimal string ("1,234.50", "12.5", " 3 ") into a number of
 * `scale` decimal places, returned as an integer. Parsing is done on the string,
 * not with parseFloat, so "0.1" + "0.2" style errors never appear.
 * Returns NaN for anything that is not a plain decimal number.
 */
export function parseScaled(input, scale) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return NaN;
    input = input.toString();
    if (/e/i.test(input)) return roundHalfAwayFromZero(Number(input) * 10 ** scale);
  }
  const text = String(input ?? '').trim().replace(/[,\s_]/g, '');
  if (text === '') return 0;
  const match = /^([+-])?(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) return NaN;
  const [, sign, whole, frac = ''] = match;
  const padded = (frac + '0'.repeat(scale + 1)).slice(0, scale + 1);
  let scaled = Number(whole || '0') * 10 ** scale + Number(padded.slice(0, scale) || '0');
  if (Number(padded[scale]) >= 5) scaled += 1; // round half away from zero
  return sign === '-' ? -scaled : scaled;
}

/** Convert a major-unit amount ("19.99") to minor units (1999) for a currency. */
export function toMinor(amount, currency) {
  return parseScaled(amount, currencyDigits(currency));
}

/** Convert minor units back to a plain number in major units. */
export function fromMinor(minor, currency) {
  return minor / 10 ** currencyDigits(currency);
}

/** Format minor units for display, e.g. 123456 USD -> "$1,234.56". */
export function formatMoney(minor, currency, locale = 'en-US') {
  const code = String(currency || 'USD').toUpperCase();
  const digits = currencyDigits(code);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(fromMinor(minor, code));
  } catch {
    return `${code} ${fromMinor(minor, code).toFixed(digits)}`;
  }
}

/**
 * Split `total` minor units across `weights` in proportion, so that the parts
 * always add up to exactly `total` (largest remainder method).
 */
export function allocate(total, weights) {
  const sumWeights = weights.reduce((a, w) => a + Math.max(0, w), 0);
  if (weights.length === 0) return [];
  if (sumWeights === 0) return weights.map(() => 0);
  const sign = total < 0 ? -1 : 1;
  const absTotal = Math.abs(total);
  const raw = weights.map((w) => (Math.max(0, w) * absTotal) / sumWeights);
  const parts = raw.map(Math.floor);
  let remainder = absTotal - parts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0 && k < order.length; k += 1, remainder -= 1) {
    parts[order[k].i] += 1;
  }
  return parts.map((p) => sign * p);
}
