import React, { useId, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { isApiError, type ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline, useIsOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery } from '@/lib/query';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  Screen,
  SkeletonRow,
  confirm,
  errorSentence,
  haptic,
  toast,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { actionKey, copyFor, type SigninAction } from '../actions';
import {
  disconnectSocial,
  fetchSigninState,
  isStateConflict,
  removeAllPasskeys,
  removePasskey,
  removePin,
  resetPin,
} from '../api';
import { PasskeysCard } from '../components/PasskeysCard';
import { PinCard } from '../components/PinCard';
import { SocialCard } from '../components/SocialCard';
import type { RunAction } from '../components/parts';
import { signinAdminKeys, signinAdminNoticeKeys } from '../keys';
import { PERSON_ID_PATTERN, type SigninState } from '../schemas';

export interface SigninMethodsScreenProps {
  /** `users.id` of the person, from the route (`/m/signin_admin/<id>`). */
  id: string;
}

/** True when the write may or may not have reached the server: no answer came back (no connection, or a timeout). */
function isLost(error: unknown): boolean {
  return isApiError(error) && (error.code === 'network' || error.code === 'timeout');
}

/** The sentence for a failed write: the server's own words when it answered, the connection hint when it did not. */
function failureSentence(error: unknown): string {
  if (isLost(error)) return "Couldn't save. Check your connection.";
  if (isApiError(error) && error.message.trim() !== '') return error.message.trim();
  return errorSentence(error as ErrorLike);
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to the Home tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/home');
}

/** Sends one action to the server and answers the new state, or null when it has to be read again. */
function perform(id: string, action: SigninAction): Promise<SigninState | null> {
  switch (action.kind) {
    case 'pin-reset':
      return resetPin(id);
    case 'pin-remove':
      return removePin(id);
    case 'passkey-remove':
      return removePasskey(id, action.passkeyId);
    case 'passkeys-remove-all':
      return removeAllPasskeys(id);
    case 'social-disconnect':
      return disconnectSocial(id, action.provider);
  }
}

/**
 * One person's sign-in methods (SIGN-01 to SIGN-06), for the sysadmin account: three cards (PIN, Passkeys, Google and
 * Apple) from `GET /admin/signin-methods/{id}`, and the actions Reset PIN, Remove PIN, Remove one or all passkeys and
 * Disconnect Google or Apple.
 *
 * - Every action asks `confirm()` first, with the sentence that says what the person will have to do next. The answer of
 *   the server is the new state: it replaces what the screen shows, and a toast says what was done.
 * - Every action needs a connection: offline, a banner says so and the buttons are grey. While one action runs all of
 *   them wait.
 * - A 409 (no PIN, a shared account, nothing connected) means the state changed under the screen: it is read again and
 *   the server's own sentence is shown.
 * - Only the sysadmin account holds `signin_admin.access`. Anyone else sees the "no access" card and the server is asked
 *   for nothing; a 403 from the server shows the same card.
 * - It is HR data: the screen blocks screenshots, the module is never written to disk, and the payload holds no PIN, hash
 *   or provider id (the schemas drop any key they do not name).
 */
export function SigninMethodsScreen({ id }: SigninMethodsScreenProps) {
  // A key of its own: expo-screen-capture allows captures again as soon as its set of keys is empty, so a screen that
  // shared the library's 'default' key with another one would lose its block when that other screen closed.
  const captureKey = useId();
  usePreventScreenCapture(`signin_admin:${captureKey}`);
  const canAccess = useCan('signin_admin.access');
  const online = useIsOnline();
  const client = useQueryClient();
  const { space } = useTheme();

  const validId = PERSON_ID_PATTERN.test(id);
  const queryKey = signinAdminKeys.detail(id);
  const query = useApiQuery<SigninState, ApiMeta>(queryKey, ({ signal }) => fetchSigninState(id, signal), {
    enabled: canAccess && validId,
    // The module is never persisted (module.ts); the query says so too, in case the module flag is ever changed.
    persist: false,
  });

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const running = useRef(false);

  const refresh = () => {
    void invalidateForNotice(client, signinAdminNoticeKeys(id));
  };

  /** Shows what the server now holds: its answer, or a fresh read when the answer was only "replayed". */
  const showAnswer = async (state: SigninState | null) => {
    if (state === null) {
      refresh();
      return;
    }
    // A read that started before the write must not land after it and bring back the old state.
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, { data: state, meta: {} });
  };

  const handleFailure = (error: unknown) => {
    haptic('error');
    if (isApiError(error)) {
      if (error.isForbidden()) {
        setRefused(true);
        toast({ message: failureSentence(error), tone: 'danger' });
        return;
      }
      if (isStateConflict(error) || error.isNotFound()) {
        // The person's methods are not what the screen showed: read them again and say what the server said.
        refresh();
        toast({ message: failureSentence(error), tone: 'info' });
        return;
      }
      if (isLost(error)) {
        // No answer came back, so the change may have been made: read the state again to show what the server holds.
        refresh();
      }
    }
    toast({ message: failureSentence(error), tone: 'danger' });
  };

  const ask = async (action: SigninAction, opener: React.RefObject<View | null>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    try {
      const copy = copyFor(action);
      const agreed = await confirm({
        title: copy.title,
        message: copy.message,
        confirmLabel: copy.confirmLabel,
        destructive: true,
        opener,
      });
      if (!agreed) return;

      setBusyKey(actionKey(action));
      try {
        await showAnswer(await perform(id, action));
        toast({ message: copy.done, tone: 'success' });
      } catch (error) {
        handleFailure(error);
      } finally {
        setBusyKey(null);
      }
    } finally {
      running.current = false;
    }
  };

  const onAction: RunAction = (action, opener) => {
    requireOnline(() => void ask(action, opener), { toast });
  };

  // --- what to show -----------------------------------------------------------------------------------------------

  const queryError = query.error;
  const serverRefused = refused || (isApiError(queryError) && queryError.isForbidden());
  const forbidden = !canAccess || serverRefused;
  const notFound = !forbidden && (!validId || (isApiError(queryError) && queryError.isNotFound()));
  const state = query.data?.data;

  const navBar = (
    <NavBar
      testID="signin-admin-nav"
      title="Sign-in methods"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: leave }}
    />
  );

  let body: React.ReactNode;
  if (forbidden) {
    body = (
      <Group>
        <ForbiddenState action={{ label: 'Go back', onPress: leave }} />
      </Group>
    );
  } else if (notFound) {
    body = (
      <Group>
        <EmptyState
          testID="signin-not-found"
          icon="people"
          tone="sand"
          title="We can't find that person"
          message="They may have been deleted. Go back to the employee list and try again."
          action={{ label: 'Go back', onPress: leave }}
        />
      </Group>
    );
  } else if (state === undefined && query.isError) {
    body = (
      <Group>
        <ErrorState
          testID="signin-error"
          title="Couldn't load sign-in methods"
          error={queryError as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      </Group>
    );
  } else if (state === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing to show: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <Group>
        <ErrorState
          testID="signin-offline-empty"
          title="Couldn't load sign-in methods"
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  } else if (state === undefined) {
    body = (
      <Group testID="signin-loading">
        <Card>
          <SkeletonRow count={3} lines={2} leading="circle" />
        </Card>
      </Group>
    );
  } else {
    const controls = { busyKey, online, onAction };
    body = (
      <>
        <PinCard pin={state.pin} canUsePin={state.can_use_pin} {...controls} />
        <PasskeysCard passkeys={state.passkeys} canUsePasskey={state.can_use_passkey} {...controls} />
        <SocialCard google={state.google} apple={state.apple} {...controls} />
        <Group testID="signin-footer" footer="Every change here is written to the activity log." />
      </>
    );
  }

  const banner =
    !forbidden && !online ? (
      <Group>
        <View style={{ gap: space.md }}>
          <Banner
            testID="signin-offline"
            tone="warn"
            icon="cloud-off"
            title="Offline · sign-in methods can't be changed"
            message={state !== undefined ? 'You can still read what was loaded.' : undefined}
          />
        </View>
      </Group>
    ) : null;

  return (
    <Screen
      testID="signin-admin-screen"
      navBar={navBar}
      onRefresh={forbidden || notFound ? undefined : () => query.refetch()}
    >
      {banner}
      {body}
    </Screen>
  );
}
