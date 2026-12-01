/**
 * What the person can do on the sign-in and security screen: set, change and remove the PIN, add and remove passkeys, connect and
 * disconnect Apple and Google. Every one of them
 *
 *  - needs a connection (the "Needs a connection" toast otherwise, nothing sent),
 *  - runs alone (a second action while one is under way is ignored),
 *  - goes through `withRecentAuth`, so a 403 `recent_auth_required` opens the password sheet once and repeats the SAME call with
 *    the password in the body,
 *  - reads `/me/security` and `/me` again after it succeeds (the Me tab and the Home card read the sign-in summary of `/me`).
 *
 * The two that live in a sheet (`savePin`, `addPasskey`) hand their failure back to the sheet, which shows it where the person is
 * looking. The rest show a toast. A closed password sheet is not a failure and shows nothing.
 *
 * The device secret of the PIN is stored and deleted through the secure-store accessors of `@/lib/storage` (`stored.deviceSecret`),
 * as the auth core does: the core exports no setter or deleter of its own (contract notes, item 5).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Passkeys from 'react-native-passkeys';
import { useQueryClient } from '@tanstack/react-query';

import { createNonce, hashNonce, isAppleCancel } from '@/features/signin/methods/apple';
import { classifyPasskeyError } from '@/features/signin/methods/passkey';
import { isApiError } from '@/lib/api';
import { currentDeviceSecret, isSharedDevice, refreshMe, useMe } from '@/lib/auth';
import { requireOnline } from '@/lib/net';
import { stored } from '@/lib/storage';
import { confirm, haptic, toast } from '@/ui';

import {
  PasskeyAnswerError,
  addPasskey as postPasskey,
  connectApple as postApple,
  disconnectSocial,
  getPasskeyChallenge,
  readAttestation,
  removePasskey as deletePasskey,
  removePin as deletePin,
  setPin as putPin,
  startGoogleConnect,
  type PasskeyItem,
  type SecurityState,
  type SocialProvider,
} from './api';
import {
  APPLE_CONNECTED,
  APPLE_DISCONNECTED,
  APPLE_FAILED,
  APPLE_TAKEN,
  GOOGLE_DISCONNECTED,
  PASSKEY_NOT_ADDED,
  PASSKEY_PHONE_CANNOT_NOW,
  PASSKEY_REMOVED,
  PIN_REMOVED,
  PIN_SAVED,
  SecurityFailure,
  sentenceOf,
} from './copy';
import {
  ReturnGate,
  browseToGoogleConnect,
  googleReport,
  type GoogleReturnStatus,
} from './googleConnect';
import { securityKey } from './keys';
import { SOCIAL_TAKEN_REASON } from './schemas';
import { isRecentAuthCancelled, withRecentAuth, type PasswordAsker, type Retry } from './withRecentAuth';

/** Which write is running, for a button that shows its spinner. `null` when nothing is. */
export type BusyKey =
  | 'pin'
  | 'pin-remove'
  | 'passkey-add'
  | `passkey-remove:${string}`
  | 'apple'
  | 'google'
  | `disconnect:${SocialProvider}`;

export interface UseSecurityActionsOptions {
  /** The password sheet's `ask`. */
  ask: PasswordAsker;
  /** Reads the server again and answers what it says now (`useSecurity().read`), or null when that failed. */
  readSecurity: () => Promise<SecurityState | null>;
}

export interface SecurityActions {
  busy: BusyKey | null;
  /**
   * The password was confirmed while a PIN was being saved, and the save is finishing: the PIN sheet stays out of sight until it
   * is done, instead of flashing back for a moment.
   */
  holding: boolean;
  /** Sets or changes the PIN. Resolves `saved`, or `ignored` (offline, or another write is under way). Rejects with what the sheet shows. */
  savePin(pin: string, confirmation: string): Promise<'saved' | 'ignored'>;
  removePin(): Promise<void>;
  /** Asks the server for a challenge, the phone for the passkey, and sends it back. Rejects with what the sheet shows. */
  addPasskey(): Promise<'added' | 'cancelled'>;
  removePasskey(item: PasskeyItem): Promise<void>;
  connectApple(): Promise<void>;
  connectGoogle(): Promise<void>;
  disconnect(provider: SocialProvider): Promise<void>;
  /** The person is back from the browser (or a link says so): read the server and say what it says. */
  reportGoogleReturn(status: GoogleReturnStatus | null): Promise<void>;
}

/** The connection check of every write: online it does nothing, offline it shows the toast. */
function ensureOnline(): boolean {
  return requireOnline(() => undefined, { toast });
}

export function useSecurityActions({ ask, readSecurity }: UseSecurityActionsOptions): SecurityActions {
  const client = useQueryClient();
  const staffId = useMe()?.user.staff_id ?? null;
  const [busy, setBusy] = useState<BusyKey | null>(null);
  const [holding, setHolding] = useState(false);
  const busyRef = useRef<BusyKey | null>(null);
  const mounted = useRef(true);
  const gate = useRef(new ReturnGate());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Runs `run` when nothing else is running; answers undefined (and does nothing) when something is. */
  const alone = useCallback(async <T>(key: BusyKey, run: () => Promise<T>): Promise<T | undefined> => {
    if (busyRef.current !== null) return undefined;
    busyRef.current = key;
    if (mounted.current) setBusy(key);
    try {
      return await run();
    } finally {
      busyRef.current = null;
      if (mounted.current) setBusy(null);
    }
  }, []);

  /** After a write: the screen's own read and `/me` (the Me tab and the Home card show the summary of `/me`). */
  const refreshAll = useCallback(() => {
    void Promise.allSettled([client.refetchQueries({ queryKey: securityKey() }), refreshMe()]);
  }, [client]);

  /** A failure of a row's action: a toast with one sentence, and the screen's picture read again when it may be old. */
  const failed = useCallback(
    (error: unknown) => {
      if (isRecentAuthCancelled(error)) return;
      haptic('error');
      toast({ message: sentenceOf(error), tone: 'danger' });
      if (isApiError(error) && (error.status === 404 || error.status === 409)) refreshAll();
    },
    [refreshAll],
  );

  // --- PIN -------------------------------------------------------------------------------------------------

  const savePin = useCallback<SecurityActions['savePin']>(
    async (pin, confirmation) => {
      if (!ensureOnline()) return 'ignored';
      const outcome = await alone('pin', async () => {
        // The phone's own secret goes along, so that the server replaces its trust row instead of adding a second one.
        const secret = staffId ? await currentDeviceSecret(staffId) : null;
        // Once the password is confirmed the save is as good as done: hold the sheet back until it is (see `holding`).
        const askAndHold: PasswordAsker = <T>(retry: Retry<T>) =>
          ask(async (password) => {
            const answer = await retry(password);
            if (mounted.current) setHolding(true);
            return answer;
          });
        const result = await withRecentAuth(
          (password) => putPin({ pin, pinConfirmation: confirmation, deviceSecret: secret }, password),
          askAndHold,
        );
        // An answer without a secret (a shared phone, or a replay) is a success: the next password sign-in brings one.
        if (result.deviceSecret && staffId && !isSharedDevice()) {
          try {
            await stored.deviceSecret.set(staffId, result.deviceSecret);
          } catch {
            // The PIN is set, but the server has replaced this phone's secret: the old one it may still hold is refused now. Drop it,
            // so the phone falls back to the password sign-in cleanly; the next password sign-in stores a new one.
            try {
              await stored.deviceSecret.clear(staffId);
            } catch {
              // Nothing more can be done here; a PIN sign-in with the old secret is refused and ends on the password.
            }
          }
        }
        refreshAll();
        haptic('success');
        toast({ message: PIN_SAVED });
        return 'saved' as const;
      }).finally(() => {
        if (mounted.current) setHolding(false);
      });
      return outcome ?? 'ignored';
    },
    [alone, ask, refreshAll, staffId],
  );

  const removePin = useCallback(async () => {
    if (!ensureOnline()) return;
    const yes = await confirm({
      title: 'Remove your PIN?',
      message: 'You will sign in with your password on this phone until you set a new PIN.',
      confirmLabel: 'Remove PIN',
      destructive: true,
    });
    if (!yes) return;
    await alone('pin-remove', async () => {
      try {
        await withRecentAuth((password) => deletePin(password), ask);
        // The server forgot every trusted phone with the PIN, so the secret this phone holds is useless now.
        if (staffId) {
          try {
            await stored.deviceSecret.clear(staffId);
          } catch {
            // It cannot open a PIN sign-in any more; the next wipe removes it.
          }
        }
        refreshAll();
        haptic('success');
        toast({ message: PIN_REMOVED });
      } catch (error) {
        failed(error);
      }
    });
  }, [alone, ask, failed, refreshAll, staffId]);

  // --- Passkeys --------------------------------------------------------------------------------------------

  const addPasskey = useCallback<SecurityActions['addPasskey']>(async () => {
    if (!ensureOnline()) return 'cancelled';
    const outcome = await alone('passkey-add', async () => {
      try {
        const challenge = await withRecentAuth((password) => getPasskeyChallenge(password), ask);

        let credential: unknown;
        try {
          credential = await Passkeys.create(challenge.request);
        } catch (error) {
          switch (classifyPasskeyError(error)) {
            case 'cancelled':
              return 'cancelled' as const;
            case 'unavailable':
              throw new SecurityFailure(PASSKEY_PHONE_CANNOT_NOW);
            default:
              throw new SecurityFailure(PASSKEY_NOT_ADDED);
          }
        }
        // The library answers null when the person backed out without an error.
        if (credential === null || credential === undefined) return 'cancelled' as const;

        const response = readAttestation(credential);
        await withRecentAuth((password) => postPasskey({ challengeId: challenge.challengeId, response }, password), ask);
        refreshAll();
        haptic('success');
        return 'added' as const;
      } catch (error) {
        if (error instanceof PasskeyAnswerError) throw new SecurityFailure(PASSKEY_NOT_ADDED);
        throw error;
      }
    });
    return outcome ?? 'cancelled';
  }, [alone, ask, refreshAll]);

  const removePasskey = useCallback(
    async (item: PasskeyItem) => {
      if (!ensureOnline()) return;
      const yes = await confirm({
        title: `Remove ${item.label}?`,
        message: "You won't be able to sign in with it any more. You can add a passkey again later.",
        confirmLabel: 'Remove passkey',
        destructive: true,
      });
      if (!yes) return;
      await alone(`passkey-remove:${item.id}`, async () => {
        try {
          await withRecentAuth((password) => deletePasskey(item.id, password), ask);
          refreshAll();
          haptic('success');
          toast({ message: PASSKEY_REMOVED });
        } catch (error) {
          failed(error);
        }
      });
    },
    [alone, ask, failed, refreshAll],
  );

  // --- Apple -----------------------------------------------------------------------------------------------

  const connectApple = useCallback(async () => {
    if (!ensureOnline()) return;
    await alone('apple', async () => {
      try {
        // The phone gets the hash of the nonce; the portal gets the raw nonce with the identity token, as the sign-in does.
        const rawNonce = createNonce();
        const nonce = await hashNonce(rawNonce);
        let credential: AppleAuthentication.AppleAuthenticationCredential;
        try {
          credential = await AppleAuthentication.signInAsync({
            requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
            nonce,
          });
        } catch (error) {
          if (isAppleCancel(error)) return;
          throw new SecurityFailure(APPLE_FAILED);
        }
        if (typeof credential.identityToken !== 'string' || credential.identityToken === '') throw new SecurityFailure(APPLE_FAILED);
        const identityToken = credential.identityToken;

        await withRecentAuth((password) => postApple({ identityToken, nonce: rawNonce }, password), ask);
        refreshAll();
        haptic('success');
        toast({ message: APPLE_CONNECTED });
      } catch (error) {
        if (isApiError(error) && error.status === 409 && error.reason === SOCIAL_TAKEN_REASON) {
          haptic('error');
          toast({ message: APPLE_TAKEN, tone: 'danger' });
          return;
        }
        failed(error);
      }
    });
  }, [alone, ask, failed, refreshAll]);

  const disconnect = useCallback(
    async (provider: SocialProvider) => {
      if (!ensureOnline()) return;
      const name = provider === 'google' ? 'Google' : 'Apple';
      const yes = await confirm({
        title: `Disconnect ${name}?`,
        message: `You won't be able to sign in with ${name} any more. You can connect it again later.`,
        confirmLabel: 'Disconnect',
        destructive: true,
      });
      if (!yes) return;
      await alone(`disconnect:${provider}`, async () => {
        try {
          await withRecentAuth((password) => disconnectSocial(provider, password), ask);
          refreshAll();
          haptic('success');
          toast({ message: provider === 'google' ? GOOGLE_DISCONNECTED : APPLE_DISCONNECTED });
        } catch (error) {
          failed(error);
        }
      });
    },
    [alone, ask, failed, refreshAll],
  );

  // --- Google ----------------------------------------------------------------------------------------------

  const reportGoogleReturn = useCallback(
    (status: GoogleReturnStatus | null) =>
      // Both roads of one trip (the browser's result and the deep link) can arrive together: the gate makes them one report.
      gate.current.run(status, async (hint) => {
        // Always read the server: the link is a hint and nothing more.
        const [fresh] = await Promise.all([readSecurity(), refreshMe()]);
        const report = googleReport({ status: hint(), connected: fresh === null ? null : fresh.google.connected });
        if (!report) return false;
        if (report.tone === 'success') haptic('success');
        else haptic('error');
        toast({ message: report.message, tone: report.tone === 'success' ? 'success' : 'danger' });
        return true;
      }),
    [readSecurity],
  );

  const connectGoogle = useCallback(async () => {
    if (!ensureOnline()) return;
    await alone('google', async () => {
      try {
        const start = await withRecentAuth((password) => startGoogleConnect(password), ask);
        const outcome = await browseToGoogleConnect(start.url);
        await reportGoogleReturn(outcome.returned ? outcome.status : null);
      } catch (error) {
        failed(error);
      }
    });
  }, [alone, ask, failed, reportGoogleReturn]);

  return { busy, holding, savePin, removePin, addPasskey, removePasskey, connectApple, connectGoogle, disconnect, reportGoogleReturn };
}
