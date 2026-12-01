import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';
import { useIsSharedDevice } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { isAppleAvailable, isPasskeySupported } from '@/features/signin/methods/support';
import {
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Screen,
  Section,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

import type { PasskeyItem } from './api';
import { NOTHING, SCREEN_TITLE } from './copy';
import { readGoogleStatus } from './googleConnect';
import { PasskeySection } from './PasskeySection';
import { PasskeySheet } from './PasskeySheet';
import { usePasswordPrompt } from './PasswordConfirmSheet';
import { PinSection } from './PinSection';
import { PinSheet } from './PinSheet';
import { SocialRow } from './SocialRow';
import { useSecurity } from './useSecurity';
import { useSecurityActions } from './useSecurityActions';

/** The capabilities of the three groups of sign-in methods (they come from the server's `MeCapabilities`). */
export const ME_ACCESS_CAP = 'me.access';
export const ME_PIN_CAP = 'me.pin';
export const ME_PASSKEY_CAP = 'me.passkey';
export const ME_SOCIAL_CAP = 'me.social';

export interface SecurityScreenProps {
  /** `?setup=pin|passkey`, from the Home "Sign in faster" card: open that sheet on arrival. Anything else is ignored. */
  setup?: string | null;
  /** `?social=google`, with `status`: the link the portal's last page opens after the Google round trip. A hint, never trusted. */
  social?: string | null;
  status?: string | null;
}

/** Back to where the screen was opened from; with nothing under it (a link), to the Me tab. */
function leave(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace('/(tabs)/me');
}

/** Takes the `social` and `status` parameters off the route once they have been read, so the same link can arrive again. */
function clearReturnParams(): void {
  try {
    router.setParams({ social: undefined, status: undefined });
  } catch {
    // Not inside a navigator (a test, a story): nothing to clear.
  }
}

/**
 * Sign-in and security (PROF-08 to PROF-13, route `/m/profile/security`): how the person signs in. Four sections, each shown only
 * when the person may use it (`me.pin`, `me.passkey`, `me.social`) AND the server says it is available (`GET /me/security`):
 *
 *  - PIN: set, change and remove (a sheet with the PIN pad, entered twice);
 *  - Passkeys: the list with Remove, and "Add a passkey" (a sheet that runs the phone's own passkey step);
 *  - Google: Connect (the system browser, when the server lets the app do it, else "Connect Google on the website") and Disconnect;
 *  - Apple: Connect (the phone's own Apple sheet) and Disconnect. iPhone only.
 *
 * On a shared phone the methods that live on the phone itself (PIN, passkeys, Apple) are not offered; a shared account has none of
 * the capabilities. Where nothing is left, one sentence says why instead of an empty screen.
 *
 * Every write needs a connection, and asks for the password once when the server wants a recent sign-in (`PasswordConfirmSheet`).
 * Pushed `/m/` screens have no global offline banner, so this one draws its own. The read is kept in memory only.
 */
export function SecurityScreen({ setup, social, status }: SecurityScreenProps = {}) {
  const { space } = useTheme();
  const online = useIsOnline();
  const sharedDevice = useIsSharedDevice();
  const canAccess = useCan(ME_ACCESS_CAP);
  const canPin = useCan(ME_PIN_CAP);
  const canPasskey = useCan(ME_PASSKEY_CAP);
  const canSocial = useCan(ME_SOCIAL_CAP);
  const manages = canPin || canPasskey || canSocial;
  const readable = canAccess && manages;

  const prompt = usePasswordPrompt();
  const security = useSecurity({ enabled: readable });
  const actions = useSecurityActions({ ask: prompt.ask, readSecurity: security.read });
  const { state, query } = security;

  // Whether this phone can do what the server offers. Null until it has been asked.
  const [passkeyOk, setPasskeyOk] = useState<boolean | null>(null);
  const [appleOk, setAppleOk] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void isPasskeySupported().then((value) => {
      if (alive) setPasskeyOk(value);
    });
    void isAppleAvailable().then((value) => {
      if (alive) setAppleOk(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Which sheet the person opened, and how many times each has been opened: every opening gets a new copy of its sheet (a React
  // key), so a PIN typed last time is not there this time.
  const [sheet, setSheet] = useState<'pin' | 'passkey' | null>(null);
  const [runs, setRuns] = useState({ pin: 0, passkey: 0 });
  const [setupUsed, setSetupUsed] = useState(false);
  const openSheet = useCallback((which: 'pin' | 'passkey') => {
    setSetupUsed(true);
    setRuns((current) => ({ ...current, [which]: current[which] + 1 }));
    setSheet(which);
  }, []);
  const closeSheet = useCallback(() => {
    setSetupUsed(true);
    setSheet(null);
  }, []);

  // --- Which sections show ---------------------------------------------------------------------------------

  const showPin = state !== undefined && canPin && !sharedDevice && state.pin.state !== 'unavailable';
  const showPasskeys = state !== undefined && canPasskey && !sharedDevice && state.passkeys.available;
  const showGoogle = state !== undefined && canSocial && state.google.available;
  const showApple = state !== undefined && canSocial && !sharedDevice && state.apple.available && Platform.OS === 'ios' && appleOk === true;
  const showAccounts = showGoogle || showApple;

  // --- Arriving with ?setup= or with the Google return link ------------------------------------------------

  // ?setup= opens that sheet once the read has said the method is there. It is worked out while rendering, and it ends the first time
  // the person opens or closes any sheet, so closing it does not bring it back.
  const wanted = setup === 'pin' || setup === 'passkey' ? setup : null;
  const arrival: 'pin' | 'passkey' | null = setupUsed
    ? null
    : wanted === 'pin' && showPin
      ? 'pin'
      : wanted === 'passkey' && showPasskeys && passkeyOk === true
        ? 'passkey'
        : null;
  const shown = sheet ?? arrival;

  const handledReturn = useRef<string | null>(null);
  const { reportGoogleReturn } = actions;
  useEffect(() => {
    // Not before the person is known: the read that tells the truth cannot start until then.
    if (!readable || social !== 'google') return;
    const key = `${social}:${status ?? ''}`;
    if (handledReturn.current === key) return;
    handledReturn.current = key;
    void reportGoogleReturn(readGoogleStatus(status)).finally(() => {
      handledReturn.current = null;
      clearReturnParams();
    });
  }, [readable, social, status, reportGoogleReturn]);

  // --- What to draw ----------------------------------------------------------------------------------------

  const refused = isApiError(query.error) && (query.error.isForbidden() || query.error.isNotFound());
  const disabled = actions.busy !== null;
  const removingId = actions.busy?.startsWith('passkey-remove:') ? actions.busy.slice('passkey-remove:'.length) : null;

  const navBar = (
    <NavBar testID="security-nav" title={SCREEN_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: leave }} />
  );

  let body: React.ReactNode;
  if (!canAccess || refused) {
    body = (
      <View style={{ paddingHorizontal: space.gutter }}>
        <ForbiddenState />
      </View>
    );
  } else if (!manages) {
    body = <Nothing kind="account" />;
  } else if (state === undefined && query.isError) {
    body = (
      <View style={{ paddingHorizontal: space.gutter }}>
        <ErrorState
          testID="security-error"
          error={query.error as ErrorLike}
          title="Couldn't load your sign-in options"
          onRetry={() => void security.refresh()}
          retrying={query.isFetching}
        />
      </View>
    );
  } else if (state === undefined && query.fetchStatus === 'paused') {
    body = (
      <View style={{ paddingHorizontal: space.gutter }}>
        <EmptyState
          testID="security-offline-empty"
          icon="cloud-off"
          tone="fill"
          title="You're offline"
          message="Connect to the internet to manage how you sign in."
          action={{ label: 'Try again', onPress: () => void security.refresh() }}
        />
      </View>
    );
  } else if (state === undefined) {
    body = <SecuritySkeleton />;
  } else if (!showPin && !showPasskeys && !showAccounts) {
    body = <Nothing kind={sharedDevice ? 'phone' : 'switchedOff'} />;
  } else {
    body = (
      <>
        {showPin ? (
          <PinSection
            state={state.pin.state}
            setAt={state.pin.setAt}
            disabled={disabled}
            removing={actions.busy === 'pin-remove'}
            onSet={() => openSheet('pin')}
            onRemove={() => void actions.removePin()}
          />
        ) : null}

        {showPasskeys ? (
          <PasskeySection
            items={state.passkeys.items}
            phoneCanAdd={passkeyOk}
            removingId={removingId}
            disabled={disabled}
            onAdd={() => openSheet('passkey')}
            onRemove={(item: PasskeyItem) => void actions.removePasskey(item)}
          />
        ) : null}

        {showAccounts ? (
          <Group testID="security-accounts">
            <Section title="Connected accounts" variant="small">
              <Card>
                {showGoogle ? (
                  <SocialRow
                    provider="google"
                    connected={state.google.connected}
                    email={state.google.email}
                    canConnectHere={state.google.connectInApp}
                    busy={actions.busy === 'google' || actions.busy === 'disconnect:google'}
                    disabled={disabled}
                    onConnect={() => void actions.connectGoogle()}
                    onDisconnect={() => void actions.disconnect('google')}
                  />
                ) : null}
                {showApple ? (
                  <SocialRow
                    provider="apple"
                    connected={state.apple.connected}
                    email={state.apple.email}
                    busy={actions.busy === 'apple' || actions.busy === 'disconnect:apple'}
                    disabled={disabled}
                    onConnect={() => void actions.connectApple()}
                    onDisconnect={() => void actions.disconnect('apple')}
                  />
                ) : null}
              </Card>
            </Section>
          </Group>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Screen
        testID="security-screen"
        navBar={navBar}
        onRefresh={readable ? () => security.refresh() : undefined}
        contentContainerStyle={{ paddingBottom: space.xxl }}
      >
        {online ? null : (
          <View style={{ paddingHorizontal: space.gutter, marginBottom: space.md }}>
            <OfflineBanner testID="security-offline" status="offline" onRetry={() => void security.refresh()} />
          </View>
        )}
        {body}
      </Screen>

      {prompt.sheet}
      <PinSheet
        key={`pin-${runs.pin}`}
        open={shown === 'pin'}
        suspended={prompt.open || actions.holding}
        hasPin={state?.pin.state === 'active'}
        isPromptOpen={prompt.isOpen}
        onClose={closeSheet}
        onSave={actions.savePin}
        onSaved={closeSheet}
      />
      <PasskeySheet
        key={`passkey-${runs.passkey}`}
        open={shown === 'passkey'}
        suspended={prompt.open}
        isPromptOpen={prompt.isOpen}
        onClose={closeSheet}
        onAdd={actions.addPasskey}
      />
    </>
  );
}

/** The one sentence that stands in for the sections when there is nothing to manage. */
function Nothing({ kind }: { kind: keyof typeof NOTHING }) {
  const { space } = useTheme();
  return (
    <View style={{ paddingHorizontal: space.gutter }}>
      <EmptyState testID={`security-nothing-${kind}`} icon="lock" tone="fill" title={NOTHING[kind].title} message={NOTHING[kind].message} />
    </View>
  );
}

/** The footprint of the real screen while the first read is out: a PIN card of three rows and a passkeys card of two. */
function SecuritySkeleton() {
  return (
    <>
      <Group testID="security-skeleton">
        <Section title="PIN" variant="small">
          <SkeletonRow count={3} card />
        </Section>
      </Group>
      <Group>
        <Section title="Passkeys" variant="small">
          <SkeletonRow count={2} card />
        </Section>
      </Group>
    </>
  );
}
