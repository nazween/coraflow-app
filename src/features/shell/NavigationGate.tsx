import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HandoffHost } from '@/features/handoff';
import { isProbeEnabled } from '@/features/probe/flag';
import { AuthEntryScreen } from '@/features/signin/screens/AuthEntryScreen';
import { playAppOpenChimeOnce } from '@/features/sound';
import { useMe } from '@/lib/auth';
import { hasPendingLink, takePendingLink } from '@/lib/links';
import { Text } from '@/ui';
import { space, useTheme } from '@/ui/theme';

import { markGateSettled } from './splash';
import { DESTINATION_HREF, isAllowedHere, useBootGate, type Destination, type Segments } from './useBootGate';
import { openLinkInput } from './wiring';

const GateContext = createContext<Destination>('splash');

/** Works out where the app belongs once (the hand-off must run once, not once per reader) and shares the answer. */
export function BootGateProvider({ children }: { children: ReactNode }) {
  const destination = useBootGate();
  return <GateContext.Provider value={destination}>{children}</GateContext.Provider>;
}

/** Where the app belongs right now: a screen of the session, or "splash" while it is not known. */
export function useGateDestination(): Destination {
  return useContext(GateContext);
}

/** The part of expo-router's router the gate moves with. */
export interface GateRouter {
  push(href: string): void;
  replace(href: string): void;
  back(): void;
  navigate(href: string): void;
  canGoBack(): boolean;
  canDismiss(): boolean;
  dismissAll(): void;
}

/** Drops every screen on top of the first one, then puts `href` in its place: nothing of the old session stays under it. */
function resetTo(router: GateRouter, href: string): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace(href);
}

const IN_APP = ['(tabs)', 'm'];

/**
 * Moves the app to the screen its destination names. The lock screen is put on top of wherever the person was (so
 * that unlocking brings them back to it); every other destination replaces the whole stack.
 */
export function goToDestination(destination: Exclude<Destination, 'splash'>, segments: Segments, router: GateRouter): void {
  const href = DESTINATION_HREF[destination];
  if (destination === 'locked') {
    if (segments[0] !== undefined && IN_APP.includes(segments[0])) router.push(href);
    else router.replace(href);
    return;
  }
  // Unlocked: go back to what the lock screen covered, when it covers something.
  if (destination === 'signedIn' && segments[0] === 'lock' && router.canGoBack()) {
    router.back();
    return;
  }
  resetTo(router, href);
}

/**
 * Keeps the navigator on the screen the session calls for (plan section 7 of the task: booting, signed out, forced, locked,
 * signed in, web mode, update required). It renders nothing. Whenever the destination changes, or the person lands on a
 * screen that does not belong to it, the stack is reset to the right one: a 401 in the middle of a module screen sends
 * the person to sign-in with nothing of the old session left under it. It also tells the splash screen when the first
 * screen is in place, and opens a link that waited for sign-in and unlock. The first time it settles on a real destination
 * it also asks for the app-open chime: once per cold start, never again for a return from the background, the lock screen or
 * a sign-out, and never awaited, so the sound cannot delay the first screen.
 */
export function NavigationGate() {
  const destination = useGateDestination();
  const router = useRouter() as unknown as GateRouter;
  const segments = useSegments() as Segments;
  const ready = Boolean(useRootNavigationState()?.key);
  const hasMe = useMe() !== null;
  const here = segments.join('/');
  const chimed = useRef(false);

  useEffect(() => {
    if (destination === 'splash' || !ready) return;
    if (!isAllowedHere(destination, segments)) goToDestination(destination, segments, router);
    markGateSettled();
    if (!chimed.current) {
      chimed.current = true;
      // Fire and forget. The call is written never to throw or reject (a sound that fails is simply not played); the guard
      // is for the day that stops being true, because nothing about a sound may stop the first screen.
      try {
        void Promise.resolve(playAppOpenChimeOnce()).catch(() => undefined);
      } catch {
        // Not awaited, not reported.
      }
    }
    // `segments` is a new array on each render; `here` says when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, ready, here, router]);

  useEffect(() => {
    if (destination !== 'signedIn' || !ready || !hasMe || !isAllowedHere('signedIn', segments)) return;
    if (!hasPendingLink()) return;
    const link = takePendingLink();
    if (link !== null) openLinkInput(link, { router });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination, ready, hasMe, here, router]);

  return null;
}

/** One labelled, full-width text button of the probe page: at least 44 pt high, like every tappable thing. */
function ProbeButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ minHeight: space.hit, justifyContent: 'center', paddingHorizontal: space.gutter }}
    >
      <Text style={{ color: color.text }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The one-time hand-off probe build (`EXPO_PUBLIC_HANDOFF_PROBE=1`) still has to offer its button on the first
 * screen. The scaffold placeholder that used to host it is the boot gate now. A normal build renders nothing here.
 */
function ProbeEntry() {
  const router = useRouter();
  if (!isProbeEnabled()) return null;
  return <ProbeButton label="Run hand-off probe" onPress={() => router.push('/probe')} />;
}

/**
 * The signed-out page of a probe build. The sign-in front door redirects as soon as it knows who signed in last,
 * which would take the probe button away before anyone could press it, so a probe build stops here first: the probe
 * button, and a button that goes on to sign in. Padded below the status bar.
 */
function ProbeSignedOut({ onContinue }: { onContinue: () => void }) {
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="gate-probe"
      style={{
        flex: 1,
        backgroundColor: color.bg,
        paddingTop: insets.top + space.lg,
        paddingBottom: insets.bottom + space.lg,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <ProbeEntry />
      <ProbeButton label="Continue to sign in" onPress={onContinue} />
    </View>
  );
}

/** The signed-out index: the PIN or password screen, after the probe page in a probe build. */
function SignedOutIndex() {
  const [continued, setContinued] = useState(false);
  if (isProbeEnabled() && !continued) return <ProbeSignedOut onContinue={() => setContinued(true)} />;
  return <AuthEntryScreen />;
}

/** The index route: a blank page in the theme's colour while the gate decides, or the PIN or password screen when signed out. */
export function GateIndex() {
  const destination = useGateDestination();
  const { color } = useTheme();
  if (destination === 'signedOut') return <SignedOutIndex />;
  return (
    <View testID="gate-index" style={{ flex: 1, backgroundColor: color.bg }}>
      <ProbeEntry />
    </View>
  );
}

/**
 * The root navigator: a plain stack with no header. The lock, update and web screens cannot be swiped away, and the
 * screens that replace one another fade instead of sliding. It also mounts the hand-off's hidden web view (nothing of it
 * is ever shown) and the gate.
 */
export function RootNavigator() {
  const { color } = useTheme();
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="lock" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="update-required" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="web" options={{ gestureEnabled: false, animation: 'fade' }} />
      </Stack>
      <NavigationGate />
      <HandoffHost />
    </>
  );
}
