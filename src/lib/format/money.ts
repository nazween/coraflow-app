/**
 * Money for people: a symbol or code, thousands separators and exactly two decimals. Written by hand rather than with
 * `Intl.NumberFormat`, so the text is the same on every phone and engine.
 */

/** Currencies with a symbol that goes straight before the number. Any other code is written as "CODE 1,200.00". */
const SYMBOLS: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' };

/** The most cents a JavaScript number holds exactly. */
const MAX_AMOUNT = Number.MAX_SAFE_INTEGER / 100;

const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** The amount as a number, or null for anything that is not a plain, finite amount. */
function toAmount(amount: unknown): number | null {
  if (typeof amount === 'string') {
    const text = amount.trim();
    return DECIMAL_TEXT.test(text) ? Number(text) : null;
  }
  return typeof amount === 'number' && Number.isFinite(amount) ? amount : null;
}

/** Whole cents of a non-negative amount, rounded half up on the decimal text (1.005 is 1.01, as people count it). */
function toCents(absolute: number): number {
  const text = String(absolute);
  // A very small number prints in exponent form ("1e-7"); it is far below half a cent.
  return text.includes('e') ? Math.round(absolute * 100) : Math.round(Number(`${text}e2`));
}

/**
 * `money(412.5, 'USD')` is "$412.50"; `money(1234567.891)` is "$1,234,567.89". The amount may be a number or the decimal
 * string the server sends. Euro and pound have their symbols; any other code is written before the number
 * ("MVR 1,500.00"). A negative amount has its minus sign in front ("-$412.50"). Anything that is not an amount gives an
 * empty string. The currency defaults to USD, also when the server sends null or something that is not text.
 */
export function money(amount: number | string | null | undefined, currency: string | null = 'USD'): string {
  const value = toAmount(amount);
  if (value === null || Math.abs(value) > MAX_AMOUNT) return '';

  const cents = toCents(Math.abs(value));
  const digits = String(cents).padStart(3, '0');
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const number = `${whole}.${digits.slice(-2)}`;

  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : 'USD';
  const symbol = SYMBOLS[code];
  const label = symbol ?? (code === '' ? '' : `${code} `);
  return `${cents > 0 && value < 0 ? '-' : ''}${label}${number}`;
}
