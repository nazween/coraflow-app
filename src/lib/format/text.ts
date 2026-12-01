/**
 * Small text helpers: initials for an avatar, a masked phone number, and the test for offering Translate.
 *
 * The character tests use plain code-point ranges, not Unicode property escapes (`\p{L}`), so they behave the same on
 * every JavaScript engine the app runs on.
 */

/**
 * The scripts people write in at the resort that are not Latin. This is the web's list for Translate (CJK, Cyrillic,
 * Arabic, Thai, Devanagari, Korean, Japanese kana) plus Thaana and Bengali and the other scripts of the staff's
 * countries. Only blocks of letters are listed, so emoji, symbols, punctuation and accented Latin never match (the web's
 * crude range 3000-9FFF also caught circled-ideograph emoji such as the one for "congratulations").
 */
const NON_LATIN_RANGES = [
  '\\u0370-\\u03FF', // Greek
  '\\u0400-\\u052F', // Cyrillic and its supplement
  '\\u0530-\\u058F', // Armenian
  '\\u0590-\\u05FF', // Hebrew
  '\\u0600-\\u06FF', // Arabic
  '\\u0750-\\u077F', // Arabic supplement
  '\\u0780-\\u07BF', // Thaana (Dhivehi)
  '\\u08A0-\\u08FF', // Arabic extended
  '\\u0900-\\u0DFF', // Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Sinhala
  '\\u0E00-\\u0EFF', // Thai and Lao
  '\\u0F00-\\u0FFF', // Tibetan
  '\\u1000-\\u109F', // Myanmar
  '\\u10A0-\\u10FF', // Georgian
  '\\u1100-\\u11FF', // Hangul Jamo
  '\\u1200-\\u139F', // Ethiopic
  '\\u1780-\\u17FF', // Khmer
  '\\u3040-\\u30FF', // Hiragana and Katakana
  '\\u3100-\\u318F', // Bopomofo and Hangul compatibility Jamo
  '\\u3400-\\u4DBF', // CJK extension A
  '\\u4E00-\\u9FFF', // CJK ideographs
  '\\uAC00-\\uD7AF', // Hangul syllables
  '\\uF900-\\uFAFF', // CJK compatibility ideographs
  '\\uFB1D-\\uFB4F', // Hebrew presentation forms
  '\\uFB50-\\uFDFF', // Arabic presentation forms A
  '\\uFE70-\\uFEFF', // Arabic presentation forms B
  '\\uFF66-\\uFF9F', // Half-width katakana
  '\\u{20000}-\\u{323AF}', // CJK extensions B to H
].join('');

/** Letters of the Latin script: ASCII, Latin-1, Latin Extended A and B, IPA, Latin Extended Additional. */
const LATIN_RANGES = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02AF\\u1E00-\\u1EFF';

const NON_LATIN = new RegExp(`[${NON_LATIN_RANGES}]`, 'u');
const LETTER = new RegExp(`[${LATIN_RANGES}${NON_LATIN_RANGES}]`, 'u');

/**
 * True when the text has a letter of a non-Latin script. It is the test that decides whether a Feed post offers
 * "Translate". One such letter is enough, as on the web. Plain English, emoji and accented Latin give false.
 */
export function isNonLatin(text: string | null | undefined): boolean {
  return typeof text === 'string' && NON_LATIN.test(text);
}

function firstLetter(word: string): string {
  for (const char of word) {
    if (LETTER.test(char)) return Array.from(char.toUpperCase())[0];
  }
  return '';
}

/**
 * The letters for an avatar: the first letter of the first word and of the last word, upper-cased. "Test Person" is "TP",
 * "Test" is "T", "Test Middle Person" is "TP". Words without a letter (numbers, symbols, emoji) are skipped. At most two
 * letters, and an empty string when the name has none.
 */
export function initials(name: string | null | undefined): string {
  if (typeof name !== 'string') return '';
  const letters = name
    .split(/\s+/)
    .map(firstLetter)
    .filter((letter) => letter !== '');
  if (letters.length === 0) return '';
  return letters.length === 1 ? letters[0] : letters[0] + letters[letters.length - 1];
}

/** Country codes of one digit (1 and 7), of two digits (the ITU list below), and of three digits (everything else). */
const ONE_DIGIT_CODE = /^[17]/;
const TWO_DIGIT_CODE = /^(?:2[07]|3[0-3469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58])/;

function countryCodeLength(digits: string): number {
  if (ONE_DIGIT_CODE.test(digits)) return 1;
  if (TWO_DIGIT_CODE.test(digits)) return 2;
  return 3;
}

/**
 * Hides all but the end of a phone number: "+9607550114" is "+960 ••• 0114". The country code stays, and so do the last
 * four digits; a number of four digits or fewer after the country code shows only the dots. A number written without a
 * country code is "••• 0114". Spaces, dashes and brackets are ignored. Not a phone number: an empty string.
 */
export function maskPhone(phone: string | null | undefined): string {
  if (typeof phone !== 'string') return '';
  let digits = phone.replace(/\D/g, '');
  if (digits === '') return '';

  let international = /[+\d]/.exec(phone)?.[0] === '+';
  if (!international && digits.startsWith('00')) {
    international = true;
    digits = digits.slice(2);
  }

  const codeLength = international ? countryCodeLength(digits) : 0;
  const national = digits.slice(codeLength);
  const body = national.length > 4 ? `••• ${national.slice(-4)}` : '•••';
  return international ? `+${digits.slice(0, codeLength)} ${body}` : body;
}
