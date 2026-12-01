import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsOnline } from '@/lib/net';
import { ACTION_BAR_BOTTOM, ACTION_BAR_SIDE, Button, Glass, haptic, toast, useTheme } from '@/ui';

import type { DetailFooterProps } from '../../slots';
import { GATE_BUTTON_HEIGHT, OFFLINE_SAVED_SENTENCE } from '../look';
import { sendGate, useBindFlowClient } from '../outbox';
import type { GateDecision } from '../types';
import { StopSheet } from './StopSheet';

/**
 * The detail's floating footer for the gate: "Let through" and "Stop", for a pass that is approved for today (`can.security_approve`
 * and `can.security_reject`). Nothing waits: the action is saved at once and goes by itself, and with no connection the toast
 * says it is saved on the phone. "Stop" asks for a reason first.
 */
export function GateFooter({ pass, close }: DetailFooterProps) {
  const client = useBindFlowClient();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const online = useIsOnline();
  const stopButton = useRef<View>(null);
  const [stopping, setStopping] = useState(false);
  // One press at a time: a second tap on a slow phone must not queue the same pass twice.
  const busy = useRef(false);

  const act = async (decision: GateDecision, reason?: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const saved = await sendGate(client, pass, decision, reason);
      if (!saved) return;
      const who = pass.person.name || 'The traveller';
      if (!online) toast({ message: OFFLINE_SAVED_SENTENCE, tone: 'info' });
      else toast({ message: decision === 'cleared' ? `${who} is let through` : `${who} was stopped`, tone: decision === 'cleared' ? 'success' : 'info' });
      close();
    } finally {
      busy.current = false;
    }
  };

  const letThrough = () => {
    haptic('success');
    void act('cleared');
  };

  const offset = Math.max(ACTION_BAR_BOTTOM, insets.bottom - 6);
  return (
    <>
      <Glass
        variant="bar"
        radius={theme.radius.bar}
        accessibilityRole="toolbar"
        testID="exit-pass-gate-bar"
        style={{ position: 'absolute', zIndex: 30, left: ACTION_BAR_SIDE, right: ACTION_BAR_SIDE, bottom: offset }}
        contentStyle={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 }}
      >
        {pass.can.security_reject ? (
          <View style={{ flex: 1 }}>
            <Button
              ref={stopButton}
              testID="exit-pass-gate-stop"
              variant="danger"
              icon="x"
              label="Stop"
              block
              style={{ minHeight: GATE_BUTTON_HEIGHT }}
              onPress={() => setStopping(true)}
            />
          </View>
        ) : null}
        {pass.can.security_approve ? (
          <View style={{ flex: 1.45 }}>
            <Button
              testID="exit-pass-gate-let-through"
              icon="check"
              label="Let through"
              block
              style={{ minHeight: GATE_BUTTON_HEIGHT }}
              onPress={letThrough}
            />
          </View>
        ) : null}
      </Glass>
      <StopSheet
        visible={stopping}
        onClose={() => setStopping(false)}
        opener={stopButton}
        name={pass.person.name}
        onSubmit={(reason) => {
          setStopping(false);
          void act('gate_rejected', reason);
        }}
      />
    </>
  );
}
