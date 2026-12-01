/**
 * What a scanned or typed code means. The pass's QR code holds the pass id as plain text (the same text the website's code holds),
 * and the website's own page for a scan is `/exitpass/verify/<id>`, so a code that is that address is read too. A pass number as
 * printed, `EPID/123`, is read as well, for a guard who types what is on the paper.
 */

const ID = /^[1-9]\d{0,9}$/;
const NUMBER = /^EPID\/([1-9]\d{0,9})$/i;
/** An address that ends in `/exitpass/verify/<id>`, with an optional slash, query or fragment after the id. */
const VERIFY_URL = /\/exitpass\/verify\/([1-9]\d{0,9})\/?(?:[?#].*)?$/i;

/** The pass id in a scanned or typed code, or null when the code is not an exit pass. */
export function passIdFromCode(raw: string): number | null {
  const text = raw.trim();
  if (text === '' || text.length > 300) return null;
  if (ID.test(text)) return Number(text);
  const number = NUMBER.exec(text);
  if (number) return Number(number[1]);
  const url = VERIFY_URL.exec(text);
  return url ? Number(url[1]) : null;
}

export const NOT_A_PASS_SENTENCE = "That code isn't an exit pass. Try again, or type the number.";
