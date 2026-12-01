/**
 * Right-to-left text. Dhivehi is written in Thaana, so a suggestion that holds a Thaana letter is laid out right to left
 * whatever language the person picked on the form: the text decides, not a setting.
 */

/** Thaana: U+0780 to U+07BF. */
const THAANA = /[ހ-޿]/;

/** True when the text holds at least one Thaana character. */
export function containsThaana(text: string | null | undefined): boolean {
  return typeof text === 'string' && THAANA.test(text);
}

/** The layout direction of a row that shows `text`. */
export function directionOf(text: string | null | undefined): 'rtl' | 'ltr' {
  return containsThaana(text) ? 'rtl' : 'ltr';
}
