import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { QrScanner } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, Button, ErrorState, Field, ForbiddenState, LinkButton, NavBar, OfflineBanner, Screen, Spinner, Text, haptic, useTheme, type ErrorLike } from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { useGoBack } from '../../hooks';
import { fetchVerify } from '../api';
import { ScanResultCard, type GateOutcome } from '../components/ScanResultCard';
import { StopSheet } from '../components/StopSheet';
import { GATE_ROUTE, GATE_KINDS, useWaitingWrites } from '../hooks';
import { GATE_BUTTON_HEIGHT } from '../look';
import { sendGate, useBindFlowClient } from '../outbox';
import { NOT_A_PASS_SENTENCE, passIdFromCode } from '../scanCode';
import type { GateDecision, VerifyResult } from '../types';

/** How long the code of the pass just handled is ignored by the camera after "Scan another". */
const RESCAN_PAUSE_MS = 2000;

/** What the screen is showing: the camera, the number field, a check in flight, an answer, or a check that failed. */
type Shown =
  | { kind: 'scan' }
  | { kind: 'type' }
  | { kind: 'checking'; id: number }
  | { kind: 'result'; result: VerifyResult; outcome: GateOutcome | null }
  | { kind: 'failed'; id: number; error: ErrorLike };

/**
 * Scans a pass at the gate (EXP-11, /m/exit_pass/security-check/scan). The camera reads the QR code (a plain pass number, or the
 * website's `/exitpass/verify/<id>` address); a number can be typed instead. The server says what the pass means, and the card
 * shows it: for a pass that is ready, the person and the days with "Let through" and "Stop"; for anything else, its sentence with an
 * icon. Two taps: scan, let through. "Scan another" empties the screen, so the next person never sees the last one's pass.
 *
 * A shared phone keeps nothing of this: the answer is held in this screen's state only.
 */
export function ScanScreen() {
  const allowed = useCan('exit_pass.security');
  const goBack = useGoBack(GATE_ROUTE);
  if (!allowed) {
    return (
      <StateFrame title="Scan a pass" onBack={goBack} testID="exit-pass-scan-forbidden-screen">
        <ForbiddenState testID="exit-pass-scan-forbidden" />
      </StateFrame>
    );
  }
  return <Scan />;
}

function Scan() {
  const client = useBindFlowClient();
  const { space, color } = useTheme();
  const goBack = useGoBack(GATE_ROUTE);
  const online = useIsOnline();
  const waiting = useWaitingWrites(GATE_KINDS);
  const [view, setView] = useState<Shown>({ kind: 'scan' });
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopButton = useRef<View>(null);
  // Which check is the current one: an answer that arrives for an earlier one (the guard has moved on) is dropped.
  const ticket = useRef(0);
  const controller = useRef<AbortController | null>(null);
  // One press at a time on the buttons of a card.
  const acting = useRef(false);
  // The pass just handled: the new camera after "Scan another" starts with no memory, so a code still in front of it is ignored
  // for a moment instead of being read again at once.
  const handled = useRef<{ id: number; at: number } | null>(null);
  // The pass of the last check, until "Scan another".
  const checked = useRef<number | null>(null);

  useEffect(
    () => () => {
      ticket.current += 1;
      controller.current?.abort();
    },
    [],
  );

  const check = useCallback(async (raw: string, fromCamera = false) => {
    const id = passIdFromCode(raw);
    const last = handled.current;
    if (fromCamera && id !== null && last !== null && last.id === id && Date.now() - last.at < RESCAN_PAUSE_MS) return;
    if (id === null) {
      setProblem(NOT_A_PASS_SENTENCE);
      haptic('warning');
      return;
    }
    setProblem(null);
    checked.current = id;
    controller.current?.abort();
    const mine = ++ticket.current;
    const abort = new AbortController();
    controller.current = abort;
    setView({ kind: 'checking', id });
    try {
      const result = await fetchVerify(id, abort.signal);
      if (mine === ticket.current) setView({ kind: 'result', result, outcome: null });
    } catch (error) {
      if (mine === ticket.current) setView({ kind: 'failed', id, error: error as ErrorLike });
    }
  }, []);

  /** Empties the screen for the next person: the old answer, the typed number and any message are gone. */
  const scanAnother = useCallback(() => {
    if (checked.current !== null) handled.current = { id: checked.current, at: Date.now() };
    checked.current = null;
    ticket.current += 1;
    controller.current?.abort();
    acting.current = false;
    setStopping(false);
    setTyped('');
    setProblem(null);
    setView({ kind: 'scan' });
  }, []);

  const act = async (decision: GateDecision, reason?: string) => {
    if (view.kind !== 'result' || acting.current) return;
    const { result } = view;
    const pass = result.pass;
    if (pass === null) return;
    acting.current = true;
    try {
      const saved = await sendGate(client, pass, decision, reason);
      if (!saved) return;
      // What the card says depends on whether the phone could reach the server when the guard pressed: with no connection the
      // action is saved on the phone and goes by itself.
      setView((current) => (current.kind === 'result' && current.result === result ? { ...current, outcome: { decision, offline: !online } } : current));
    } finally {
      acting.current = false;
    }
  };

  const body = (() => {
    switch (view.kind) {
      case 'scan':
        return (
          <View style={{ flex: 1 }}>
            {problem ? <Banner testID="exit-pass-scan-problem" tone="warn" title={problem} style={{ marginHorizontal: space.gutter, marginBottom: space.sm }} /> : null}
            <QrScanner
              testID="exit-pass-scanner"
              onCode={(value) => void check(value, true)}
              onManualEntry={() => {
                setProblem(null);
                setView({ kind: 'type' });
              }}
              purpose="CoraFlow uses the camera to read the QR code of an exit pass. Nothing is recorded or saved."
              hint="Point the camera at the pass."
            />
          </View>
        );
      case 'type':
        return (
          <View testID="exit-pass-type" style={{ gap: space.md, paddingHorizontal: space.gutter }}>
            <Field
              testID="exit-pass-number"
              label="Pass number"
              value={typed}
              onChange={(text) => {
                setTyped(text);
                setProblem(null);
              }}
              hint="The number on the pass, such as 123 or EPID/123."
              error={problem ?? undefined}
              keyboardType="numbers-and-punctuation"
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void check(typed)}
              maxLength={40}
            />
            <Button
              testID="exit-pass-number-check"
              label="Check pass"
              block
              disabled={typed.trim() === ''}
              style={{ minHeight: GATE_BUTTON_HEIGHT }}
              onPress={() => void check(typed)}
            />
            <LinkButton testID="exit-pass-use-camera" label="Use the camera instead" icon="qr" style={{ alignSelf: 'center' }} onPress={scanAnother} />
          </View>
        );
      case 'checking':
        return (
          <View
            testID="exit-pass-checking"
            accessible
            accessibilityLabel="Checking the pass"
            accessibilityState={{ busy: true }}
            style={{ alignItems: 'center', gap: space.md, padding: space.xxl }}
          >
            <Spinner size={28} color={color.muted} />
            <Text role="callout" tone="muted">
              Checking the pass
            </Text>
          </View>
        );
      case 'failed':
        return (
          <View style={{ gap: space.md, paddingHorizontal: space.gutter }}>
            <ErrorState
              testID="exit-pass-scan-failed"
              title="Couldn't check this pass"
              error={view.error}
              onRetry={() => void check(String(view.id))}
              retrying={false}
            />
            <LinkButton testID="exit-pass-scan-failed-another" label="Scan another" icon="qr" style={{ alignSelf: 'center' }} onPress={scanAnother} />
          </View>
        );
      case 'result':
        return (
          <ScanResultCard
            result={view.result}
            outcome={view.outcome}
            stopRef={stopButton}
            onLetThrough={() => {
              haptic('success');
              void act('cleared');
            }}
            onStop={() => setStopping(true)}
            onScanAnother={scanAnother}
          />
        );
    }
  })();

  const scanning = view.kind === 'scan';
  return (
    <>
      <Screen
        testID="exit-pass-scan-screen"
        scroll={!scanning}
        navBar={<NavBar testID="exit-pass-scan-nav" title="Scan a pass" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        {!online || waiting > 0 ? (
          <OfflineBanner
            testID="exit-pass-scan-offline"
            status={online ? 'online' : 'offline'}
            pendingCount={waiting}
            style={{ marginHorizontal: space.gutter, marginBottom: space.sm }}
          />
        ) : null}
        {body}
      </Screen>
      <StopSheet
        visible={stopping}
        onClose={() => setStopping(false)}
        opener={stopButton}
        name={view.kind === 'result' ? view.result.pass?.person.name : undefined}
        onSubmit={(reason) => {
          setStopping(false);
          void act('gate_rejected', reason);
        }}
      />
    </>
  );
}
