/**
 * The words of the sign-in and security screen, in one place so that the screen, the sheets and the tests read the same
 * sentences. Plain English, short, one idea each.
 */
import { lockoutSentence } from '@/features/signin/components/errors';
import { isApiError } from '@/lib/api';
import { errorSentence, type ErrorLike } from '@/ui';

export const SCREEN_TITLE = 'Sign-in and security';

export const PIN_RULE = '6 to 8 digits';
export const PIN_RULE_MORE = 'Not all the same digit, not a run like 123456, and not your birth date.';

export const PIN_SAVED = 'PIN saved';
export const PIN_REMOVED = 'PIN removed';
export const PASSKEY_REMOVED = 'Passkey removed';
export const APPLE_CONNECTED = 'Apple connected';
export const APPLE_DISCONNECTED = 'Apple disconnected';
export const GOOGLE_CONNECTED = 'Google connected';
export const GOOGLE_DISCONNECTED = 'Google disconnected';

/** The sentence the server uses for a 409 `taken`; the app keeps its own so that a changed server text cannot change it. */
export const APPLE_TAKEN = 'That Apple account is already connected to another staff member.';
export const GOOGLE_TAKEN = 'That Google account is already connected to another staff member.';
export const GOOGLE_EXPIRED = 'That took too long. Try connecting Google again.';
export const GOOGLE_FAILED = "Google couldn't be connected. Try again.";
export const GOOGLE_UNCHECKED = "We couldn't check your Google connection. Pull down to refresh.";
export const GOOGLE_WEBSITE = 'Connect Google on the website';

export const PASSKEY_NOT_ADDED = "The passkey wasn't added. You can try again.";
export const PASSKEY_PHONE_CANNOT = "This phone can't create a passkey.";
/** The phone said it cannot make a passkey at this moment (the add sheet; the person is signed in, so no "sign in another way"). */
export const PASSKEY_PHONE_CANNOT_NOW = "This phone can't create a passkey right now.";

export const APPLE_FAILED = "Apple couldn't be connected. Try again.";
export const SOMETHING_WENT_WRONG = 'Something went wrong. Try again.';

/** A sentence made for the person, carried as an error so that a sheet can show it as it is. */
export class SecurityFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityFailure';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * The one sentence for whatever a write threw: the app's own sentence when it made one, the lockout with its wait for a 429, the
 * server's sentence for its refusals, and the generic one for anything else (a technical message is never shown).
 */
export function sentenceOf(error: unknown): string {
  if (error instanceof SecurityFailure) return error.message;
  if (isApiError(error)) {
    if (error.status === 429) return lockoutSentence(error);
    // A refusal with its own reason ("passkeys are not available", "that Apple account is taken") carries a sentence the server wrote
    // for the person; the app's words for a bare 404 or 403 would say less than it does.
    if (error.reason && error.message.trim() !== '') return error.message.trim();
    return errorSentence(error as ErrorLike);
  }
  return SOMETHING_WENT_WRONG;
}

/** The explanation that stands in for the sections when there is nothing to manage. */
export const NOTHING = {
  account: {
    title: 'This account uses a password',
    message: "PIN, passkeys and connected accounts aren't available for it. Sign in with your password each time.",
  },
  phone: {
    title: 'This phone is shared',
    message: 'On a shared phone you sign in with your password each time. PIN, passkeys and Apple sign-in stay off here.',
  },
  switchedOff: {
    title: 'Nothing to set up yet',
    message: "The other ways to sign in aren't switched on yet. Your password still works.",
  },
} as const;
