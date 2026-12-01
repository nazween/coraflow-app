/**
 * The six things the sysadmin can do to a person's sign-in methods, with the words of each: the question that asks
 * first, the sentence that says what the person will have to do next, and the toast that follows.
 *
 * The sentences are the plan's (wave D section 5.9). Nothing here holds a PIN, a hash or a provider's id.
 */
import type { SocialProvider } from './schemas';

export type SigninAction =
  | { kind: 'pin-reset' }
  | { kind: 'pin-remove' }
  | { kind: 'passkey-remove'; passkeyId: number; label: string }
  | { kind: 'passkeys-remove-all' }
  | { kind: 'social-disconnect'; provider: SocialProvider };

/** One string per action instance, to say which button is busy. */
export function actionKey(action: SigninAction): string {
  switch (action.kind) {
    case 'passkey-remove':
      return `passkey-remove:${action.passkeyId}`;
    case 'social-disconnect':
      return `social-disconnect:${action.provider}`;
    default:
      return action.kind;
  }
}

export function providerName(provider: SocialProvider): string {
  return provider === 'google' ? 'Google' : 'Apple';
}

export interface ActionCopy {
  title: string;
  /** What the person will have to do next. */
  message: string;
  confirmLabel: string;
  /** The toast after the server has answered. */
  done: string;
}

export function copyFor(action: SigninAction): ActionCopy {
  switch (action.kind) {
    case 'pin-reset':
      return {
        title: 'Reset this PIN?',
        message: 'They will choose a new PIN at their next password sign-in.',
        confirmLabel: 'Reset PIN',
        done: 'PIN reset',
      };
    case 'pin-remove':
      return {
        title: 'Remove this PIN?',
        message: 'They will sign in with their password until they set a PIN again.',
        confirmLabel: 'Remove PIN',
        done: 'PIN removed',
      };
    case 'passkey-remove':
      return {
        title: action.label.trim() === '' ? 'Remove this passkey?' : `Remove ${action.label.trim()}?`,
        message: 'They can add a passkey again from their profile.',
        confirmLabel: 'Remove passkey',
        done: 'Passkey removed',
      };
    case 'passkeys-remove-all':
      return {
        title: 'Remove all passkeys?',
        message: 'They will be asked to add a passkey again.',
        confirmLabel: 'Remove all',
        done: 'All passkeys removed',
      };
    case 'social-disconnect': {
      const name = providerName(action.provider);
      return {
        title: `Disconnect ${name}?`,
        message: 'They can connect again from their profile.',
        confirmLabel: 'Disconnect',
        done: `${name} disconnected`,
      };
    }
  }
}
