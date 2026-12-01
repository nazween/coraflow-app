import React, { useRef } from 'react';
import { View } from 'react-native';

import { FactsCard, PersonHeader, type Fact } from '@/features/workflow';
import { Button, Card, IconCircle, LinkButton, Text, useTheme } from '@/ui';

import { leaveLabel, transferLabel } from '../../choices';
import { rangeText } from '../../format';
import type { ExitPass } from '../../types';
import { GATE_BUTTON_HEIGHT, OFFLINE_SAVED_SENTENCE, departureStatus, resultLook } from '../look';
import type { GateDecision, VerifyResult } from '../types';

/** What the guard has already done with the pass on screen. */
export interface GateOutcome {
  decision: GateDecision;
  /** The phone had no connection: the action is saved and goes by itself. */
  offline: boolean;
}

export interface ScanResultCardProps {
  result: VerifyResult;
  /** Set once Let through or Stop was pressed: the buttons give way to what happened. */
  outcome: GateOutcome | null;
  onLetThrough: () => void;
  /** Opens the sheet that asks why the person is stopped. */
  onStop: () => void;
  onScanAnother: () => void;
  /** Gets the Stop button, so that the sheet can give focus back to it. */
  stopRef?: React.Ref<View>;
  testID?: string;
}

function factsOf(pass: ExitPass): Fact[] {
  const facts: Fact[] = [
    { label: 'Leaving', value: rangeText(pass) },
    { label: 'Going to', value: pass.destination, icon: 'pin' },
    { label: 'Transport', value: transferLabel(pass.transfer_mode), icon: pass.transfer_mode === 'Boat' ? 'boat' : 'plane' },
    { label: 'Purpose', value: leaveLabel(pass.leave_type) },
  ];
  if (pass.number) facts.push({ label: 'Pass number', value: pass.number });
  return facts;
}

/**
 * What a scan means, as a card the guard reads at a glance (the answers of `GET /exit-passes/{id}/verify`):
 *  - `ready`: the traveller, the days and where they go, with "Let through" (primary) and "Stop", 56 pt high;
 *  - every other answer: an icon, a headline and the server's sentence (not today, expired, waiting for approval, rejected, stopped
 *    already, already checked, not found), and "Scan another";
 *  - once the guard has acted: what was done, and "Scan another". With no connection it says the action is saved on the phone.
 * Nothing on the card is kept: "Scan another" replaces it with the next scan.
 */
export function ScanResultCard({ result, outcome, onLetThrough, onStop, onScanAnother, stopRef, testID = 'exit-pass-scan-result' }: ScanResultCardProps) {
  const { space } = useTheme();
  const pass = result.pass;
  const stopRefLocal = useRef<View>(null);
  // A "ready" answer with no pass in it cannot be acted on: it is read as an answer the app does not know.
  const code = result.result === 'ready' && !pass ? 'unknown' : result.result;
  const look = resultLook(code);
  const who = pass?.person.name || pass?.person.staff_id || 'The traveller';

  const scanAnother = (
    <Button
      testID={`${testID}-another`}
      variant="primary"
      icon="qr"
      label="Scan another"
      block
      style={{ minHeight: GATE_BUTTON_HEIGHT }}
      onPress={onScanAnother}
    />
  );

  // The guard has acted.
  if (outcome) {
    const cleared = outcome.decision === 'cleared';
    const sentence = outcome.offline ? OFFLINE_SAVED_SENTENCE : cleared ? `${who} is let through.` : `${who} was stopped.`;
    return (
      <View testID={testID} accessibilityLiveRegion="polite" style={{ gap: space.lg, paddingHorizontal: space.gutter }}>
        <Card padded style={{ alignItems: 'center' }}>
          <View style={{ alignItems: 'center', gap: space.sm }}>
            <IconCircle icon={cleared ? 'check-circle' : 'x-circle'} tone={cleared ? 'teal' : 'sand'} size="lg" />
            <Text role="title" tone="lagoon" testID={`${testID}-title`} style={{ textAlign: 'center' }}>
              {cleared ? 'Let through' : 'Stopped at the gate'}
            </Text>
            <Text role="callout" tone="muted" testID={`${testID}-sentence`} style={{ textAlign: 'center' }}>
              {sentence}
            </Text>
          </View>
        </Card>
        {scanAnother}
      </View>
    );
  }

  // A pass that is ready: who, when, and the two buttons.
  if (code === 'ready' && pass) {
    return (
      <View testID={testID} accessibilityLiveRegion="polite" style={{ gap: space.sm }}>
        <PersonHeader person={pass.person} status={{ ...departureStatus('approved'), testID: `${testID}-status` }} style={{ paddingTop: space.sm }} />
        <FactsCard testID={`${testID}-facts`} facts={factsOf(pass)} style={{ marginBottom: space.sm }} />
        <View style={{ gap: space.md, paddingHorizontal: space.gutter }}>
          <Button
            testID={`${testID}-let-through`}
            icon="check"
            label="Let through"
            block
            style={{ minHeight: GATE_BUTTON_HEIGHT }}
            onPress={onLetThrough}
          />
          <Button
            ref={stopRef ?? stopRefLocal}
            testID={`${testID}-stop`}
            variant="danger"
            icon="x"
            label="Stop"
            block
            style={{ minHeight: GATE_BUTTON_HEIGHT }}
            onPress={onStop}
          />
          <LinkButton testID={`${testID}-another`} label="Scan another" icon="qr" style={{ alignSelf: 'center' }} onPress={onScanAnother} />
        </View>
      </View>
    );
  }

  // Everything else: the sentence, with an icon.
  const sentence = result.message !== '' ? result.message : look.sentence;
  return (
    <View testID={testID} accessibilityLiveRegion="polite" style={{ gap: space.lg, paddingHorizontal: space.gutter }}>
      <Card padded>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <IconCircle icon={look.icon} tone={look.tone} size="lg" />
          <Text role="title" tone="lagoon" testID={`${testID}-title`} accessibilityRole="header" style={{ textAlign: 'center' }}>
            {look.title}
          </Text>
          <Text role="callout" tone="muted" testID={`${testID}-sentence`} style={{ textAlign: 'center' }}>
            {sentence}
          </Text>
          {pass ? (
            <Text role="caption" tone="muted" testID={`${testID}-who`} style={{ textAlign: 'center' }}>
              {[pass.person.name, pass.person.department].filter((part) => part && part !== '').join(' · ')}
            </Text>
          ) : null}
        </View>
      </Card>
      {scanAnother}
    </View>
  );
}
