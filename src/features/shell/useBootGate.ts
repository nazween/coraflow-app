/**
 * The boot gate: which screen the app belongs on, as a function of the session, the settings and the launch hand-off.
 *
 *   booting                                   splash (nothing is known yet)
 *   signedOut, hand-off still running         splash (the hand-off may sign the person in)
 *   settings not read yet (2.5 s at most)     splash
 *   a 426, or installed version < minimum     /update-required            (no way past it)
 *   settings.mode "web"                       /web                        (the rollback to the website)
 *   signedOut                                 "/"  (the index route sends the person to the PIN or password screen)
 *   forced:first_login / forced:new_pin       the forced screen
 *   locked                                    /lock
 *   signedIn                                  /(tabs)/home
 *
 * The decision itself is `decideDestination`, a pure function. `useBootGate` gathers its inputs.
 */
import { useEffect, useRef, useState } from 'react';

import { useSessionStatus, type SessionStatus } from '@/lib/auth';
import { useHandoff } from '@/features/handoff';

import { waitForOnline } from './network';
import { useSettings } from './useSettings';
import { useUpgradeRequired } from './upgrade';

export type Destination =
  | 'splash'
  | 'update'
  | 'web'
  | 'signedOut'
  | 'forced:first_login'
  | 'forced:new_pin'
  | 'locked'
  | 'signedIn';

export interface GateInput {
  status: SessionStatus;
  /** The launch hand-off has ended, or was not needed. */
  handoffDone: boolean;
  /** The settings were read (or failed), or the wait for them ran out. */
  settingsSettled: boolean;
  /** A 426 was seen, or the installed version is below the minimum. */
  mustUpgrade: boolean;
  /** settings.mode is "web". */
  webMode: boolean;
}

/** The whole routing rule. Pure, so that a test can walk every row of the table above. */
export function decideDestination(input: GateInput): Destination {
  if (input.status === 'booting') return 'splash';
  if (input.status === 'signedOut' && !input.handoffDone) return 'splash';
  if (!input.settingsSettled) return 'splash';
  if (input.mustUpgrade) return 'update';
  if (input.webMode) return 'web';
  switch (input.status) {
    case 'signedOut':
      return 'signedOut';
    case 'forced:first_login':
      return 'forced:first_login';
    case 'forced:new_pin':
      return 'forced:new_pin';
    case 'locked':
      return 'locked';
    default:
      return 'signedIn';
  }
}

/** The route of each destination. "/" is the index route, which shows the PIN or password screen to a signed-out phone. */
export const DESTINATION_HREF = {
  update: '/update-required',
  web: '/web',
  signedOut: '/',
  'forced:first_login': '/(auth)/forced-password',
  'forced:new_pin': '/(auth)/forced-pin',
  locked: '/lock',
  signedIn: '/(tabs)/home',
} as const satisfies Record<Exclude<Destination, 'splash'>, string>;

/** How long the splash waits for the settings at launch before the app starts on defaults. */
export const SETTINGS_GRACE_MS = 2500;

/** How long the hand-off waits for a connection before it uses its one chance anyway. */
export const HANDOFF_ONLINE_WAIT_MS = 3000;

/**
 * Runs the launch hand-off when the very first state after the boot is "signedOut" (a phone that holds a session never
 * needs it, and a person who signs out later must not be handed the old web session again). Answers true once it
 * has ended or was not needed. While it runs the shell keeps the splash screen.
 */
function useHandoffDone(status: SessionStatus): boolean {
  const { run } = useHandoff();
  const [seen, setSeen] = useState<SessionStatus | null>(null);
  const [done, setDone] = useState(false);
  const started = useRef(false);
  const mounted = useRef(true);

  // The first state the boot ends in, kept for good: later sign-outs never start the hand-off. It is used in the very render
  // that sees it, so that the sign-in screen is not decided for one frame before the hand-off has been looked at.
  const first = seen ?? (status === 'booting' ? null : status);
  if (seen === null && first !== null) setSeen(first);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (first !== 'signedOut' || started.current) return;
    started.current = true;
    void (async () => {
      await waitForOnline(HANDOFF_ONLINE_WAIT_MS);
      // It never rejects; a hand-off that ends in 'signed_in' has already moved the session by now.
      await run().catch(() => 'none');
      if (mounted.current) setDone(true);
    })();
  }, [first, run]);

  return first !== 'signedOut' || done;
}

/** The settings wait is over once they were read, or after SETTINGS_GRACE_MS. */
function useSettingsSettled(readSettled: boolean): boolean {
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceOver(true), SETTINGS_GRACE_MS);
    return () => clearTimeout(timer);
  }, []);
  return readSettled || graceOver;
}

/** Where the app belongs right now. Mount it once (BootGateProvider does); everything else reads the context. */
export function useBootGate(): Destination {
  const status = useSessionStatus();
  const { settings, settled } = useSettings();
  const { required } = useUpgradeRequired();
  const handoffDone = useHandoffDone(status);
  const settingsSettled = useSettingsSettled(settled);

  return decideDestination({
    status,
    handoffDone,
    settingsSettled,
    mustUpgrade: required,
    webMode: settings?.mode === 'web',
  });
}

/** The first parts of the current route as expo-router reports them: ["(auth)", "sign-in"], ["lock"], []. */
export type Segments = readonly string[];

const ALWAYS_ALLOWED = ['dev', 'probe'];
const FORCED_SCREENS: Record<string, string> = { 'forced:first_login': 'forced-password', 'forced:new_pin': 'forced-pin' };

/**
 * Whether the screen the person is on already belongs to the destination, so that the shell leaves it alone.
 * The developer gallery and the probe are not part of the session and stay reachable. A signed-out phone may be on the
 * index route (which redirects to the PIN or password screen) and on any sign-in screen except the forced ones.
 */
export function isAllowedHere(destination: Exclude<Destination, 'splash'>, segments: Segments): boolean {
  const [first, second] = segments;
  if (first !== undefined && ALWAYS_ALLOWED.includes(first)) return true;
  switch (destination) {
    case 'update':
      return first === 'update-required';
    case 'web':
      return first === 'web';
    case 'locked':
      return first === 'lock';
    case 'forced:first_login':
    case 'forced:new_pin':
      return first === '(auth)' && second === FORCED_SCREENS[destination];
    case 'signedOut':
      if (first === undefined || first === 'handoff') return true;
      return first === '(auth)' && second !== 'forced-password' && second !== 'forced-pin';
    case 'signedIn':
      return first === '(tabs)' || first === 'm' || first === '+not-found';
  }
}
