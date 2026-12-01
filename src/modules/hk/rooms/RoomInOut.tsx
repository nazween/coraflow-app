import React from 'react';
import { View } from 'react-native';

import { Icon, PressableScale, Text, useTheme, type HapticKind, type IconName } from '@/ui';

import type { SlotState, Visit } from '../schemas';

export type IoState = 'ready' | 'recorded' | 'off';

/** What each button shows: its state and the words under its name. */
export interface IoLook {
  state: IoState;
  sub: string;
}

/** The word under a button that is off because the visit is somebody else's. */
export const NOT_YOUR_VISIT = 'Not your visit';

/**
 * The words under a Room in / Room out button that is off. Whose visit it is comes first; then the server's own reason for a service
 * that cannot be worked now (the sentence the web page shows under its disabled buttons, "Morning service closed at 17:00"), or
 * "Closed" when it sent none.
 */
export function offWord(visit: Visit | null, state: SlotState): string {
  if (visit && visit.mine === false) return NOT_YOUR_VISIT;
  if (!state.open) return state.reason ?? 'Closed';
  // The visit is done and locked while the service is still open: only a supervisor can change it.
  return visit && visit.state === 'completed' ? 'Locked' : 'Closed';
}

/**
 * Room in and Room out, as the mockup has them (review M3: the pair sits right under the status, so the first action of a To do room
 * needs no scrolling):
 *
 *   Room in   ready      "Tap as you go in"     the room has no visit and its service can be worked
 *             recorded   the time               there is a visit; the button shows when the attendant went in
 *             off        `closedWord`           the room has no visit and its service cannot be worked
 *   Room out  off        "After Room in"        no visit yet, or no entry time
 *             off        "Not needed"           an outcome that finishes the visit without a service
 *             ready      "Tap as you leave"     in, and not out yet
 *             recorded   the time               out
 *             off        `closedWord`           the visit is not the attendant's to change, or the service cannot be worked
 *
 * `closedWord` is `offWord`: "Not your visit", the server's reason for the closed service, "Locked" or "Closed".
 */
export function ioLooks(input: { visit: Visit | null; canAct: boolean; closedWord: string }): { in: IoLook; out: IoLook } {
  const { visit, canAct, closedWord } = input;
  const recordedIn = visit !== null && (visit.in_time !== '' || visit.in_at !== null);
  const recordedOut = visit !== null && (visit.out_time !== '' || visit.out_at !== null);
  const noService = visit !== null && (visit.dnd || visit.refused || visit.double_lock);

  const inLook: IoLook = recordedIn
    ? { state: 'recorded', sub: visit?.in_time || '–' }
    : visit !== null
      ? { state: 'off', sub: 'Not recorded' }
      : canAct
        ? { state: 'ready', sub: 'Tap as you go in' }
        : { state: 'off', sub: closedWord };

  let outLook: IoLook;
  if (recordedOut) outLook = { state: 'recorded', sub: visit?.out_time || '–' };
  else if (visit === null || !recordedIn) outLook = { state: 'off', sub: 'After Room in' };
  else if (noService) outLook = { state: 'off', sub: 'Not needed' };
  else if (canAct) outLook = { state: 'ready', sub: 'Tap as you leave' };
  else outLook = { state: 'off', sub: closedWord };

  return { in: inLook, out: outLook };
}

interface IoButtonProps {
  testID: string;
  name: 'Room in' | 'Room out';
  icon: IconName;
  look: IoLook;
  haptic: HapticKind;
  onPress: () => void;
}

function IoButton({ testID, name, icon, look, haptic, onPress }: IoButtonProps) {
  const { color, radius, space } = useTheme();
  const ready = look.state === 'ready';
  const recorded = look.state === 'recorded';
  const fill = ready ? color.coral : recorded ? color.tealTint : color.fill;
  const tone = ready ? 'onCoral' : recorded ? 'tealInk' : 'muted';
  const ink = ready ? color.onCoral : recorded ? color.tealInk : color.muted;

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={recorded ? `${name}, ${look.sub}` : name}
      accessibilityHint={ready ? undefined : look.sub}
      accessibilityState={{ disabled: !ready }}
      disabled={!ready}
      haptic={haptic}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 64,
        borderRadius: radius.btn,
        backgroundColor: fill,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        justifyContent: 'center',
        gap: 2,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Icon name={recorded ? 'check' : icon} size={20} color={ink} />
        <Text role="body" tone={tone}>
          {name}
        </Text>
      </View>
      <Text role="caption" tone={tone} tabular>
        {look.sub}
      </Text>
    </PressableScale>
  );
}

export interface RoomInOutProps {
  visit: Visit | null;
  /** The service can be worked now and the visit (if any) is the attendant's to change. */
  canAct: boolean;
  /** The words under a button that is off (`offWord`). */
  closedWord?: string;
  onIn: () => void;
  onOut: () => void;
  testID?: string;
}

export function RoomInOut({ visit, canAct, closedWord = 'Closed', onIn, onOut, testID = 'hk-io' }: RoomInOutProps) {
  const { space } = useTheme();
  const looks = ioLooks({ visit, canAct, closedWord });
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: space.sm }}>
      <IoButton testID={`${testID}-in`} name="Room in" icon="door-in" look={looks.in} haptic="light" onPress={onIn} />
      <IoButton testID={`${testID}-out`} name="Room out" icon="exit" look={looks.out} haptic="success" onPress={onOut} />
    </View>
  );
}
