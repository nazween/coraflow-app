import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, LinearTransition, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { formatDate } from '@/lib/format';
import { Button, Icon, Pill, PressableScale, Text, TextArea, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import type { Census, Room, RoomsData, Slot } from '../schemas';
import { CounterList } from './CounterList';
import { useRoomActions } from './hooks';
import { NotesThread } from './NotesThread';
import { OutcomeChips } from './OutcomeChips';
import { RoomInOut, offWord } from './RoomInOut';
import { pickedChip, statusOf } from './status';

export interface RoomCardProps {
  room: Room;
  slot: Slot;
  /** The rooms answer with the writes on their way laid over it: the service window, the catalog and the board day come from here. */
  data: RoomsData;
  open: boolean;
  onToggle: () => void;
  /** The log reminder lists this room: it is outlined. */
  reminded?: boolean;
  /** When the rooms answer was last read. */
  roomsUpdatedAt: number;
}

/** The mockup's card travel: 320 ms on the ease. Under Reduce Motion the card just appears. */
const LAYOUT = LinearTransition.duration(duration.morph).easing(easing.ease).reduceMotion(ReduceMotion.Never);
const APPEAR = FadeIn.duration(duration.fade).reduceMotion(ReduceMotion.Never);

function Chevron({ open }: { open: boolean }) {
  const { color, reduceMotion } = useTheme();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = reduceMotion ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: duration.morph, easing: easing.ease, reduceMotion: ReduceMotion.Never });
  }, [open, reduceMotion, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 90}deg` }] }));
  return (
    <Animated.View style={style}>
      <Icon name="chev-r" size={20} color={color.chevron} strokeWidth="strong" />
    </Animated.View>
  );
}

/** "2 Adults / 1 Child". */
export function guestsOf(census: Census | null, pax: number | null): string | null {
  if (census && census.adults + census.children > 0) {
    const adults = `${census.adults} ${census.adults === 1 ? 'Adult' : 'Adults'}`;
    return census.children > 0 ? `${adults} / ${census.children} ${census.children === 1 ? 'Child' : 'Children'}` : adults;
  }
  return pax !== null && pax > 0 ? `${pax} ${pax === 1 ? 'guest' : 'guests'}` : null;
}

function stayOf(arrival: string | null, departure: string | null): string | null {
  const parts: string[] = [];
  const arr = arrival ? formatDate(arrival, { year: 'never' }) : '';
  const dep = departure ? formatDate(departure, { year: 'never' }) : '';
  if (arr) parts.push(`Arr ${arr}`);
  if (dep) parts.push(`Dep ${dep}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * One room of My rooms (mockup phone 6, review M3). The header is the whole card's button: the room, what the TV board says about it,
 * the guests, and the status pill (icon and word). It expands in place (320 ms, the chevron turns); one card is open at a time, which the
 * list decides. An open card, top to bottom:
 *
 *   the lines the visit carries ("Sent late (no signal)", "Closed automatically at 17:00", who logged it)
 *   Room in / Room out (within the first 300 pt)
 *   the outcome chips: Do not disturb, Double lock, Service refused, Refused (one at a time)
 *   the linen and item counters of the catalog, Beddings changed
 *   the supervisor's comment, when there is one
 *   Done
 *   the notes thread with Add note
 *
 * The minibar is not on this card: it is a different job with its own screen.
 */
export function RoomCard({ room, slot, data, open, onToggle, reminded = false, roomsUpdatedAt }: RoomCardProps) {
  const { color, radius, shadow, space, reduceMotion } = useTheme();
  const actions = useRoomActions({ room, slot, service: data.service, catalog: data.catalog, noteDate: data.note_date });
  const visit = room.visits[slot];
  const status = statusOf(visit);
  const slotState = data.service.slots[slot];
  const sheet = actions.sheet;

  const mine = visit === null || visit.mine;
  const editable = visit !== null && visit.state === 'draft' && visit.mine && slotState.open;
  const canAct = visit === null ? slotState.open : editable;
  const noService = sheet.dnd || sheet.refused || sheet.double_lock;
  // While the visit of an outcome picked on a To do room is being opened, the picked chip shows and the sheet is read only.
  const picking = actions.picking;
  const countersOff = !editable || noService || picking;
  const guests = guestsOf(room.census, visit?.pax ?? null);
  const stay = stayOf(room.info.arrival_date, room.info.departure_date);
  const board = [room.info.label, room.info.arrival ? `arrives ${room.info.arrival}` : null].filter((part): part is string => !!part).join(' · ');
  // What a screen reader says for the header: the room and its status first, then what the TV board says about it.
  const details = [room.info.label, room.info.arrival ? `arrives ${room.info.arrival}` : null, guests, stay].filter((part): part is string => !!part);
  const summary = `Room ${room.room_no}, ${status.label}${reminded ? ', still to log' : ''}${details.length > 0 ? `. ${details.join(', ')}` : ''}`;

  return (
    <Animated.View
      testID={`hk-room-${room.room_no}`}
      layout={reduceMotion ? undefined : LAYOUT}
      style={[
        { borderRadius: radius.card, backgroundColor: color.card, borderWidth: reminded ? 2 : 0, borderColor: color.coralInk },
        shadow.card,
      ]}
    >
      <PressableScale
        testID={`hk-room-${room.room_no}-head`}
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityState={{ expanded: open }}
        scaleTo={1}
        onPress={onToggle}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 72 }}
      >
        <Text role="title2" tone="lagoon" style={{ minWidth: 52 }}>
          {room.room_no}
        </Text>
        <View style={{ flex: 1, gap: 3 }}>
          {board ? (
            <Text role="subhead">
              {board}
            </Text>
          ) : null}
          {guests || stay ? (
            <Text role="caption" tone="muted">
              {[guests, stay].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginTop: 2 }}>
            <Pill testID={`hk-room-${room.room_no}-status`} label={status.label} icon={status.icon} tone={status.tone} />
            {reminded ? <Pill label="Still to log" icon="alert" tone="coral" /> : null}
          </View>
        </View>
        <Chevron open={open} />
      </PressableScale>

      {open ? (
        <Animated.View entering={APPEAR} testID={`hk-room-${room.room_no}-body`} style={{ gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          {visit && (visit.sent_late_label || visit.auto_closed_label || !mine) ? (
            <View style={{ gap: space.xs }}>
              {visit.auto_closed_label ? (
                <Text testID="hk-auto-closed" role="subhead" tone="coralInk">
                  {visit.auto_closed_label}
                </Text>
              ) : null}
              {visit.sent_late_label ? (
                <Text testID="hk-sent-late" role="subhead" tone="muted">
                  {visit.sent_late_label}
                </Text>
              ) : null}
              {!mine ? (
                <Text role="subhead" tone="muted">
                  {`Logged by ${visit.attendant || 'another attendant'}`}
                </Text>
              ) : null}
            </View>
          ) : null}

          <RoomInOut visit={visit} canAct={canAct} closedWord={offWord(visit, slotState)} onIn={actions.roomIn} onOut={actions.roomOut} />

          <OutcomeChips value={pickedChip(sheet)} onChange={actions.chooseOutcome} disabled={!canAct || picking} />

          <View style={{ gap: space.sm }}>
            <CounterList catalog={data.catalog} sheet={sheet} disabled={countersOff} onCount={actions.setCounter} onBeddings={actions.setBeddings} />
            {visit === null ? (
              <Text role="caption" tone="muted">
                Tap Room in to start counting.
              </Text>
            ) : null}
          </View>

          {visit?.comment ? (
            <TextArea testID="hk-comment" label="Comment" hint="From your supervisor." value={visit.comment} onChange={() => undefined} disabled />
          ) : null}

          {visit !== null && visit.state === 'draft' && visit.mine ? (
            <Button testID="hk-done" label="Done" icon="check" block haptic="success" disabled={!editable || picking} onPress={actions.done} />
          ) : null}
          {visit !== null && visit.state === 'completed' ? (
            <Text role="caption" tone="muted">
              This room is done and locked. Only a supervisor can change it.
            </Text>
          ) : null}

          <NotesThread room={room} roomsUpdatedAt={roomsUpdatedAt} onAddNote={actions.addNote} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
