import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, LinearTransition, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, LinkButton, Pill, PressableScale, Text, useTheme } from '@/ui';
import { duration, easing } from '@/ui/theme';

import { statusOf } from '../../rooms/status';
import { SLOTS, type Slot } from '../../schemas';
import { guestsText, type BoardRoom } from '../schemas';
import { VisitPill, minibarLook } from './StatusPills';

export interface BoardRoomCardProps {
  room: BoardRoom;
  open: boolean;
  onToggle: () => void;
  /** Opens a visit of the room in the editor. */
  onOpenVisit: (id: number) => void;
}

const SLOT_LABEL: Record<Slot, string> = { morning: 'Morning', evening: 'Evening' };

/** The mockup's card travel: 320 ms on the ease. Under Reduce Motion the body just appears. */
const LAYOUT = LinearTransition.duration(duration.morph).easing(easing.ease).reduceMotion(ReduceMotion.Never);
const APPEAR = FadeIn.duration(duration.fade).reduceMotion(ReduceMotion.Never);

/** The chevron that turns a quarter turn while the card opens (the same as the attendant's room cards). */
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

function Service({ room, slot, hasVisits, onOpenVisit }: { room: BoardRoom; slot: Slot; hasVisits: boolean; onOpenVisit: (id: number) => void }) {
  const { space } = useTheme();
  const visit = room.visits[slot];
  const id = `hk-admin-room-card-${room.room_no}-${slot}`;
  if (!visit) return hasVisits ? <Text role="subhead" tone="muted">{`${SLOT_LABEL[slot]}: no visit yet`}</Text> : null;
  // What was handed over, in the server's own words: each count with the label its catalogue gives the counter, which the admin may
  // change, so the key alone is not the name. The line is shown only when something was, as on the website.
  const given = visit.handed_over;
  return (
    <View testID={`${id}-facts`} style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text role="subhead">{SLOT_LABEL[slot]}</Text>
        <VisitPill visit={visit} />
      </View>
      <Text role="caption" tone="muted">
        {`${visit.attendant ?? 'Unknown attendant'} · in ${visit.in_time || 'not yet'} · out ${visit.out_time || 'not yet'}`}
      </Text>
      {given ? (
        <Text role="caption" tone="muted">
          {`Handed over: ${given}`}
        </Text>
      ) : null}
      {visit.auto_closed_label ? (
        <Text role="subhead" tone="coralInk">
          {visit.auto_closed_label}
        </Text>
      ) : null}
      {visit.sent_late_label ? (
        <Text role="subhead" tone="muted">
          {visit.sent_late_label}
        </Text>
      ) : null}
      {visit.comment ? (
        <Text role="body">
          {visit.comment}
        </Text>
      ) : null}
      <LinkButton testID={id} label="Open visit" size="sm" icon="chev-r" onPress={() => onOpenVisit(visit.id as number)} accessibilityLabel={`Open the ${SLOT_LABEL[slot].toLowerCase()} visit of room ${room.room_no}`} />
    </View>
  );
}

function Minibar({ room }: { room: BoardRoom }) {
  const { space } = useTheme();
  const areas = room.minibar.areas;
  if (areas.length === 0) return null;
  return (
    <View style={{ gap: space.xs }}>
      <Text role="subhead">Minibar</Text>
      {areas.map((area) => {
        const look = minibarLook(area.status);
        const items = area.items.map((item) => `${item.label} x${item.qty}`).join(', ');
        const second = area.second_items?.map((item) => `${item.label} x${item.qty}`).join(', ');
        return (
          <View key={`${room.room_no}:${area.area}`} style={{ gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
              {areas.length > 1 ? <Text role="subhead">{area.area_label}</Text> : null}
              <Pill label={look.label} icon={look.icon} tone={look.tone} />
              {area.saved_at ? (
                <Text role="caption" tone="muted">
                  {`saved ${area.saved_at}`}
                </Text>
              ) : null}
            </View>
            {items !== '' ? (
              <Text role="caption" tone="muted">
                {items}
              </Text>
            ) : null}
            {area.second_open ? (
              <Text role="caption" tone="coralInk">
                Second refill open
              </Text>
            ) : null}
            {second ? (
              <Text role="caption" tone="muted">
                {`Second refill: ${second}`}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Notes({ room }: { room: BoardRoom }) {
  const { space } = useTheme();
  const notes = room.notes;
  return (
    <View style={{ gap: space.xs }}>
      <Text role="subhead">{notes.length > 0 ? `Room notes · ${notes.length}` : 'Room notes'}</Text>
      {notes.length === 0 ? (
        <Text role="caption" tone="muted">
          No notes for this room yet.
        </Text>
      ) : (
        notes.map((note) => (
          <View key={note.id} style={{ gap: 2 }}>
            <Text role="caption" tone="muted">
              {[note.authorName, note.day, note.time, note.movedFrom ? `Moved from ${note.movedFrom}` : null].filter(Boolean).join(' · ')}
            </Text>
            <Text role="body">{note.body}</Text>
          </View>
        ))
      )}
    </View>
  );
}

/**
 * One room of the rooms board (HK-14). The header is the whole card's button and says, without opening it: the room, what the TV board
 * says about it (status, arrival time), the guests, the status of the morning and the evening service, the Minibar and how many notes the
 * room has. It opens in place (320 ms); one card is open at a time, which the list decides. An open card shows, top to bottom:
 *
 *   each service with a visit: who logged it, the times, what was handed over, the lines the visit carries, the comment, and Open visit
 *   the earlier comment, when the board still shows one
 *   the Minibar of each area of the room
 *   the room's notes of the board day (read only: corrections are made on the TV board)
 *
 * Notes are never written here: the thread lives with the guest until check-out and is shared with the attendant and the TV board.
 */
export function BoardRoomCard({ room, open, onToggle, onOpenVisit }: BoardRoomCardProps) {
  const { color, radius, shadow, space, reduceMotion } = useTheme();
  const id = `hk-admin-room-card-${room.room_no}`;
  const guests = guestsText(room.census);
  const status = room.info.label ?? null;
  const board = [status, room.info.arrival ? `arrives ${room.info.arrival}` : null].filter((part): part is string => part !== null).join(' · ');
  const notes = room.notes.length > 0 ? `${room.notes.length} ${room.notes.length === 1 ? 'note' : 'notes'}` : null;
  const hasVisits = SLOTS.some((slot) => room.visits[slot] !== null);
  // The room's own Minibar status is the strongest outcome of its areas (the server works it out); a room with areas and nothing saved is "Not done yet".
  const minibar = room.minibar.status !== null || room.minibar.areas.length > 0 ? minibarLook(room.minibar.status) : null;
  const services = SLOTS.map((slot) => `${SLOT_LABEL[slot]}, ${statusOf(room.visits[slot]).label}`);
  const summary = `Room ${room.room_no}. ${services.join('. ')}.${board ? ` ${board}.` : ''}${guests ? ` ${guests}.` : ''}${minibar ? ` Minibar, ${minibar.label}.` : ''}${notes ? ` ${notes}.` : ''}`;

  return (
    <Animated.View testID={id} layout={reduceMotion ? undefined : LAYOUT} style={[{ borderRadius: radius.card, backgroundColor: color.card }, shadow.card]}>
      <PressableScale
        testID={`${id}-head`}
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
          {board ? <Text role="subhead">{board}</Text> : null}
          {guests ? (
            <Text role="caption" tone="muted">
              {guests}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginTop: 2 }}>
            {SLOTS.map((slot) => (
              <View key={slot} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text role="caption" tone="muted">
                  {SLOT_LABEL[slot]}
                </Text>
                <VisitPill visit={room.visits[slot]} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginTop: 2 }}>
            {minibar ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <Text role="caption" tone="muted">
                  Minibar
                </Text>
                <Pill label={minibar.label} icon={minibar.icon} tone={minibar.tone} />
              </View>
            ) : null}
            {notes ? (
              <Text role="caption" tone="muted">
                {notes}
              </Text>
            ) : null}
          </View>
        </View>
        <Chevron open={open} />
      </PressableScale>

      {open ? (
        <Animated.View entering={APPEAR} testID={`${id}-body`} style={{ gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
          {SLOTS.map((slot) => (
            <Service key={slot} room={room} slot={slot} hasVisits={hasVisits} onOpenVisit={onOpenVisit} />
          ))}
          {room.earlier_comment ? (
            <View style={{ gap: 2 }}>
              <Text role="subhead">Earlier comment</Text>
              <Text role="body">{room.earlier_comment}</Text>
            </View>
          ) : null}
          <Minibar room={room} />
          <Notes room={room} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
