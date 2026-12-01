/**
 * Turns what an applicant typed into a link the phone may open. Applicants are members of the public and the form
 * is open to anyone, so nothing they typed is trusted: a link is made only from text that is really an address, phone
 * number or web page, and anything else stays plain text on screen.
 */

const EMAIL = /^[^\s@?&#:/\\]+@[^\s@?&#:/\\]+\.[^\s@?&#:/\\]+$/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WEB_SCHEME = /^https?:\/\/[^\s/?#]+/i;
const DOMAIN_LIKE = /^[^\s/?#]+\.[^\s/?#]{2,}([/?#]\S*)?$/;

/** `mailto:` for an address that is only an address (no `?cc=`, no spaces, no second address), else null. */
export function mailtoLink(email: string | null | undefined): string | null {
  const value = (email ?? '').trim();
  return EMAIL.test(value) ? `mailto:${value}` : null;
}

/** `tel:` with digits and a leading plus only, for a number with at least five digits, else null. */
export function telLink(phone: string | null | undefined): string | null {
  const value = (phone ?? '').trim();
  const digits = value.replace(/\D/g, '');
  if (digits.length < 5 || digits.length > 20) return null;
  return `tel:${value.startsWith('+') ? '+' : ''}${digits}`;
}

/**
 * A web address to open in the in-app browser: `http` or `https` only. A page typed without its scheme
 * (`linkedin.com/in/example`) gets `https://`. Any other scheme (`javascript:`, `file:`, `tel:`, an app link) and any
 * text that is not an address gives null, and the screen then shows it as plain text.
 */
export function webLink(address: string | null | undefined): string | null {
  const value = (address ?? '').trim();
  if (value === '' || /[\s\u0000-\u001f]/.test(value)) return null;
  if (WEB_SCHEME.test(value)) return value;
  if (SCHEME.test(value)) return null;
  return DOMAIN_LIKE.test(value) ? `https://${value}` : null;
}
