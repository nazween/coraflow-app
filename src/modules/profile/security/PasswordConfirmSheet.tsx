import React, { useCallback, useEffect, useRef, useState } from 'react';

import { lockoutSentence } from '@/features/signin/components/errors';
import { isApiError } from '@/lib/api';
import { Button, Field, Sheet, useTheme } from '@/ui';

import { RecentAuthCancelled, type PasswordAsker, type Retry } from './withRecentAuth';

export const PASSWORD_TITLE = 'Enter your password';
export const PASSWORD_SUBTITLE = "For your security, confirm it's you before you change how you sign in.";

export interface PasswordConfirmSheetProps {
  visible: boolean;
  /** The call with the typed password is running. The sheet cannot be closed and the button shows its spinner. */
  busy: boolean;
  /** The server's sentence for a wrong password, or the wait after too many tries. Null when there is nothing to say. */
  error: string | null;
  /** The person confirms. The password is handed over here and is not kept by the sheet. */
  onSubmit: (password: string) => void;
  /** The person closed the sheet. */
  onCancel: () => void;
}

/**
 * The sheet that asks for the password again (wave A plan 3.4: "PasswordConfirmSheet appears on `recent_auth_required`"). It has
 * one secure field with a visible label, a hint about why it asks, and "Confirm".
 *
 * The field's text lives in the form inside the sheet, not in the screen: it is emptied the moment it is handed to `onSubmit` and
 * is gone with the sheet. A wrong password therefore comes back to an empty field and the server's sentence under it.
 */
export function PasswordConfirmSheet({ visible, busy, error, onSubmit, onCancel }: PasswordConfirmSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onCancel}
      title={PASSWORD_TITLE}
      subtitle={PASSWORD_SUBTITLE}
      detents={['fit']}
      dismissible={!busy}
    >
      <PasswordForm busy={busy} error={error} onSubmit={onSubmit} />
    </Sheet>
  );
}

function PasswordForm({ busy, error, onSubmit }: Pick<PasswordConfirmSheetProps, 'busy' | 'error' | 'onSubmit'>) {
  const { space } = useTheme();
  const [password, setPassword] = useState('');

  const submit = () => {
    if (busy || password === '') return;
    const typed = password;
    // Handed over and forgotten: the field is empty again before the call is out.
    setPassword('');
    onSubmit(typed);
  };

  return (
    <>
      <Field
        testID="security-password"
        label="Password"
        value={password}
        onChange={setPassword}
        error={error ?? undefined}
        hint="The one you use to sign in."
        secure
        autoFocus
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button
        testID="security-password-confirm"
        label="Confirm"
        loading={busy}
        loadingLabel="Checking…"
        disabled={password === ''}
        block
        onPress={submit}
        style={{ marginTop: space.md }}
      />
    </>
  );
}

interface Pending {
  retry: Retry<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

interface PromptState {
  busy: boolean;
  error: string | null;
}

export interface PasswordPrompt {
  /** For `withRecentAuth`: opens the sheet and settles with what the retry settles with. */
  ask: PasswordAsker;
  /** True while the sheet is open (or opening). Read it in the same tick as `ask`: it is set before the sheet shows. */
  isOpen: () => boolean;
  /** The same, as state, for a render. */
  open: boolean;
  /** Render it once in the screen. */
  sheet: React.ReactElement;
}

/**
 * The promise side of the password sheet. `ask(retry)` opens the sheet; the person types the password; the sheet runs
 * `retry(password)` and stays open while it runs:
 *
 *  - it settles: the sheet closes and `ask` settles the same way (a retry that fails for another reason reaches the caller);
 *  - the server says the password is wrong (422 on `current_password`): the sentence shows under the field, the sheet stays;
 *  - the server says "too many tries" (429): the wait shows under the field, the sheet stays;
 *  - the sheet is closed: `ask` rejects with `RecentAuthCancelled`.
 *
 * One prompt at a time. A second `ask` while one is open is refused with `RecentAuthCancelled`. A screen that goes away with the
 * sheet open cancels it.
 */
export function usePasswordPrompt(): PasswordPrompt {
  const [state, setState] = useState<PromptState | null>(null);
  const pending = useRef<Pending | null>(null);
  const working = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const left = pending.current;
      pending.current = null;
      left?.reject(new RecentAuthCancelled());
    };
  }, []);

  const show = (next: PromptState | null) => {
    if (mounted.current) setState(next);
  };

  const ask = useCallback<PasswordAsker>(
    <T,>(retry: Retry<T>) =>
      new Promise<T>((resolve, reject) => {
        // A screen that is gone has nobody to ask: the write is not made.
        if (pending.current || !mounted.current) {
          reject(new RecentAuthCancelled());
          return;
        }
        pending.current = { retry: retry as Retry<unknown>, resolve: resolve as (value: unknown) => void, reject };
        if (mounted.current) setState({ busy: false, error: null });
      }),
    [],
  );

  const submit = async (password: string) => {
    const current = pending.current;
    if (!current || working.current) return;
    working.current = true;
    show({ busy: true, error: null });
    try {
      const result = await current.retry(password);
      pending.current = null;
      show(null);
      current.resolve(result);
    } catch (error) {
      if (isApiError(error) && error.status === 422 && error.fields.current_password) {
        // A wrong password: say so and let the person type it again.
        show({ busy: false, error: error.fields.current_password[0] });
      } else if (isApiError(error) && error.status === 429) {
        show({ busy: false, error: lockoutSentence(error) });
      } else {
        pending.current = null;
        show(null);
        current.reject(error);
      }
    } finally {
      working.current = false;
    }
  };

  const cancel = () => {
    if (working.current) return;
    const current = pending.current;
    pending.current = null;
    show(null);
    current?.reject(new RecentAuthCancelled());
  };

  const sheet = (
    <PasswordConfirmSheet
      visible={state !== null}
      busy={state?.busy ?? false}
      error={state?.error ?? null}
      onSubmit={(password) => void submit(password)}
      onCancel={cancel}
    />
  );

  return { ask, isOpen: () => pending.current !== null, open: state !== null, sheet };
}

