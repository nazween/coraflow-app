import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { env } from '@/env';

import { classifyLanding } from './classify';

export type ProbeOutcome = 'running' | 'home' | 'login' | 'timeout';
type Landing = Exclude<ProbeOutcome, 'running' | 'timeout'>;

/** The three words the probe is allowed to show. */
export const PROBE_RESULT_TEXT: Record<Exclude<ProbeOutcome, 'running'>, string> = {
  home: 'landed on /home',
  login: 'landed on /login',
  timeout: 'timed out',
};

export const PROBE_TIMEOUT_MS = 8000;

/**
 * How long a finished load on /home or /login is held before it counts. Android reports a failed main-frame
 * load as a finished load first and sends the error event right after it, so a landing only counts when no
 * error follows within this window.
 */
export const PROBE_SETTLE_DELAY_MS = 300;

interface Props {
  webBase?: string;
  appVersion?: string;
  buildNumber?: string;
  timeoutMs?: number;
}

/** Load-end events of react-native-webview carry either a navigation or, after a failed load, an error. */
interface LoadEndNative {
  url?: string;
  code?: unknown;
}

/**
 * Stage 0 spike: does the portal session of the old store app survive in this app?
 *
 * It loads webBase + "/home" in a hidden web view that shares the default cookie store (not incognito), waits
 * for the first settled navigation that ends on /home or /login (8 s cap) and shows only where it landed, with
 * the app version and build. It never shows the page, reads no page content, stores nothing and sends nothing
 * anywhere: the only traffic is the page load itself, and the web view is removed as soon as a result is shown.
 *
 * A load that failed never counts as a landing: an HTTP error (status 400 or more, for example a challenge page
 * on mobile data, 419 or 503) or a network error on /home or /login is ignored, so such a run ends as
 * "timed out" unless a later clean load settles it.
 *
 * Event order, from react-native-webview 13.16: on iOS an HTTP error arrives before its load-end event; on
 * Android an HTTP error arrives before its load-end event (and before its load-start event), while a network
 * error arrives after a load-end event for the failing URL, followed by a second load-end that carries the error.
 */
export function HandoffProbe({
  webBase = env.webBase,
  appVersion = env.appVersion,
  buildNumber = env.buildNumber,
  timeoutMs = PROBE_TIMEOUT_MS,
}: Props) {
  const dark = useColorScheme() === 'dark';
  const [outcome, setOutcome] = useState<ProbeOutcome>('running');
  const [run, setRun] = useState(0);
  const settled = useRef(false);
  // An HTTP error was reported for a load whose load-end event has not arrived yet: that load-end is dropped.
  const failedLoadPending = useRef(false);
  // A landing waiting out PROBE_SETTLE_DELAY_MS before it counts.
  const candidate = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dropCandidate = useCallback(() => {
    if (candidate.current === null) return false;
    clearTimeout(candidate.current);
    candidate.current = null;
    return true;
  }, []);

  const settle = useCallback(
    (next: Exclude<ProbeOutcome, 'running'>) => {
      if (settled.current) return;
      settled.current = true;
      dropCandidate();
      setOutcome(next);
    },
    [dropCandidate],
  );

  useEffect(() => {
    settled.current = false;
    failedLoadPending.current = false;
    dropCandidate();
    const timer = setTimeout(() => settle('timeout'), timeoutMs);
    return () => {
      clearTimeout(timer);
      dropCandidate();
    };
  }, [run, timeoutMs, settle, dropCandidate]);

  const onLoadEnd = useCallback(
    (native: LoadEndNative) => {
      if (settled.current) return;
      // The second load-end of a failed load carries the error itself (it has a code): never a landing.
      if (native.code !== undefined) return;
      if (failedLoadPending.current) {
        failedLoadPending.current = false;
        return;
      }
      const landing: Landing | null = classifyLanding(native.url, webBase);
      if (!landing) return;
      dropCandidate();
      candidate.current = setTimeout(() => {
        candidate.current = null;
        settle(landing);
      }, PROBE_SETTLE_DELAY_MS);
    },
    [dropCandidate, settle, webBase],
  );

  const onHttpError = useCallback(
    (statusCode: number) => {
      if (statusCode < 400) return;
      // Normally the error comes first and marks the load-end that follows; if a landing is already waiting,
      // the error belongs to it.
      if (!dropCandidate()) failedLoadPending.current = true;
    },
    [dropCandidate],
  );

  const onLoadError = useCallback(() => {
    // The load-end that went before this error (Android) is not a landing. The load-end that comes with the
    // error is recognised by its code, so nothing stays marked for later: a failed load that also had an HTTP
    // error ends here, and the next clean load must still count.
    dropCandidate();
    failedLoadPending.current = false;
  }, [dropCandidate]);

  const ink = dark ? '#FFFFFF' : '#000000';
  const muted = dark ? '#A4B0BC' : '#4A5560';
  const message = outcome === 'running' ? 'Checking the saved portal session' : PROBE_RESULT_TEXT[outcome];

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: dark ? '#0B1418' : '#FFFFFF' }]}>
      <View style={styles.center}>
        <Text accessibilityRole="header" style={[styles.title, { color: ink }]}>
          Hand-off probe
        </Text>
        <Text accessibilityLiveRegion="polite" testID="probe-result" style={[styles.result, { color: ink }]}>
          {message}
        </Text>
        <Text testID="probe-version" style={[styles.meta, { color: muted }]}>
          {`Version ${appVersion}, build ${buildNumber}`}
        </Text>
        {outcome !== 'running' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Run the hand-off probe again"
            onPress={() => {
              setOutcome('running');
              setRun((count) => count + 1);
            }}
            style={styles.button}
          >
            <Text style={styles.buttonText}>Run again</Text>
          </Pressable>
        ) : null}
      </View>
      {/*
        Hidden and mounted only while the probe runs: one pixel, transparent, ignored by VoiceOver and touches.
        containerStyle matters: react-native-webview wraps the native view in a flex: 1 container that would
        otherwise take the free height of the screen.
      */}
      {outcome === 'running' ? (
        <WebView
          key={run}
          source={{ uri: `${webBase}/home` }}
          sharedCookiesEnabled
          incognito={false}
          onLoadEnd={(event) => onLoadEnd(event.nativeEvent as LoadEndNative)}
          onHttpError={(event) => onHttpError(event.nativeEvent.statusCode)}
          onError={onLoadError}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          containerStyle={styles.hidden}
          style={styles.hidden}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: '600' },
  result: { fontSize: 22, fontWeight: '500', textAlign: 'center' },
  meta: { fontSize: 15 },
  // Coral is a fill with black ink, never text on white.
  button: {
    minHeight: 48,
    minWidth: 160,
    paddingHorizontal: 24,
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: '#F3955F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#000000', fontSize: 17, fontWeight: '600' },
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
