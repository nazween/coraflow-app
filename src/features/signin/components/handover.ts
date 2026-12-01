/**
 * How the PIN screen tells the password form why it sent the person there.
 *
 * The URL carries only a reason code (`reason=pin_locked` or `reason=pin_unavailable`), never a sentence: every
 * route can be opened from a `coraflow://` link, so text taken from the URL would let anyone put their own words
 * above the sign-in form. The password form turns a known code into a sentence and ignores anything else.
 *
 * The server's own sentence for the reason is kept here, in memory, by the PIN screen just before it navigates.
 * The password form shows it only when the code in the URL matches the code it was stored with; otherwise it
 * shows the fixed sentence for that code. A link cannot reach this store.
 */

export const SIGNIN_REASONS = ['pin_locked', 'pin_unavailable'] as const;
export type SigninReason = (typeof SIGNIN_REASONS)[number];

/** What the password form says for each reason when the server sent no sentence of its own. */
export const SIGNIN_REASON_SENTENCES: Record<SigninReason, string> = {
  pin_locked: 'Your PIN is locked. Sign in with your password to choose a new one.',
  pin_unavailable: "PIN isn't set up for this ID on this phone. Sign in with your password.",
};

/** Longest server sentence kept; anything longer is not a hand-over notice and the fixed sentence is used. */
const MAX_NOTICE_LENGTH = 300;

let pending: { reason: SigninReason; text: string } | null = null;

export function isSigninReason(value: unknown): value is SigninReason {
  return typeof value === 'string' && (SIGNIN_REASONS as readonly string[]).includes(value);
}

/** Called by the PIN screen just before it opens the password form for `reason`. */
export function handOverToPassword(reason: SigninReason, serverText: string | null | undefined): void {
  const text = typeof serverText === 'string' ? serverText.trim() : '';
  pending = text !== '' && text.length <= MAX_NOTICE_LENGTH ? { reason, text } : null;
}

/** The sentence to show for a reason taken from the URL: null for anything that is not a known code. */
export function signinNotice(reason: unknown): string | null {
  if (!isSigninReason(reason)) return null;
  if (pending && pending.reason === reason) return pending.text;
  return SIGNIN_REASON_SENTENCES[reason];
}

/** Forgets the stored server sentence once the password form has read it. */
export function clearHandover(): void {
  pending = null;
}
