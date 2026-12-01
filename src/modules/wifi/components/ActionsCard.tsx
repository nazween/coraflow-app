import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Card, Group, Pill, Row, useTheme, type SheetProps } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { resetsLeft, sentText, waitText } from '../format';
import type { WifiState } from '../types';
import { NeedsConnection } from './NeedsConnection';

export interface ActionsCardProps {
  state: WifiState;
  /** No connection: both rows are grey, and a press on one says "Needs a connection". */
  offline: boolean;
  /** A reset is being applied: "Reset in progress", and the rows cannot be used. */
  updating: boolean;
  /** A reset request is on its way. */
  resetting: boolean;
  now: number;
  onRequest: (opener: SheetProps['opener']) => void;
  onReset: (opener: SheetProps['opener']) => void;
}

/** The Pending pill pops in (".pop": 340 ms with the spring curve); under Reduce Motion it only fades. */
function PendingPill() {
  const { reduceMotion } = useTheme();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(1, { duration: duration.standard, easing: easing.spring, reduceMotion: ReduceMotion.Never });
  }, [progress]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, progress.value * 2),
    transform: reduceMotion ? [] : [{ scale: 0.8 + 0.2 * progress.value }],
  }));
  return (
    <Animated.View style={style}>
      <Pill label="Pending" icon="clock" tone="sky" />
    </Animated.View>
  );
}

function resetSubtitle(state: WifiState, updating: boolean): string {
  if (updating) return 'Reset in progress';
  if (state.resets.left <= 0) {
    const wait = state.resets.retryAfter;
    return `No resets left today · try again ${wait !== null && wait > 0 ? `in ${waitText(wait)}` : 'tomorrow'}`;
  }
  return `Signs out every device · ${resetsLeft(state.resets.left)}`;
}

/**
 * The two actions under the devices: ask for another device, and reset the code. The first row has the states of the mockup:
 * a button, "Request sent" with a Pending pill, and "You have the most devices allowed" (not a button).
 */
export function ActionsCard({ state, offline, updating, resetting, now, onRequest, onReset }: ActionsCardProps) {
  const requestRef = useRef<View>(null);
  const resetRef = useRef<View>(null);
  const { request } = state;

  let requestRow: React.ReactNode;
  if (request.atMaximum) {
    requestRow = (
      <Row
        key="request"
        testID="wifi-request-row"
        icon="check-circle"
        title="You have the most devices allowed"
        subtitle={`${state.deviceLimit} of ${state.maxDevices}`}
      />
    );
  } else if (request.pending) {
    const sent = sentText(request.pending.createdAt, now);
    requestRow = (
      <Row
        key="request"
        testID="wifi-request-row"
        icon="clock"
        title="Request sent"
        subtitle={sent === '' ? 'Waiting for IT' : `Waiting for IT · ${sent}`}
        trailing={<PendingPill />}
      />
    );
  } else {
    const blocked = updating || !request.canRequest;
    requestRow = (
      <NeedsConnection key="request" offline={offline && !blocked}>
        <Row
          ref={requestRef}
          testID="wifi-request-row"
          icon="plus"
          title="Request another device"
          subtitle={`IT reviews it · you can have up to ${state.maxDevices}`}
          disabled={offline || blocked}
          onPress={() => onRequest(requestRef)}
        />
      </NeedsConnection>
    );
  }

  const resetBlocked = updating || resetting || state.resets.left <= 0;
  const resetRow = (
    <NeedsConnection key="reset" offline={offline && !resetBlocked}>
      <Row
        ref={resetRef}
        testID="wifi-reset-row"
        icon="refresh"
        title="Reset my code"
        subtitle={resetSubtitle(state, updating)}
        disabled={offline || resetBlocked}
        onPress={() => onReset(resetRef)}
      />
    </NeedsConnection>
  );

  return (
    <Group footer="Your code is personal. If someone else is using it, reset it.">
      <Card testID="wifi-actions-card">
        {requestRow}
        {resetRow}
      </Card>
    </Group>
  );
}
