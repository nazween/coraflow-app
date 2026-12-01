import React, { useMemo, useRef } from 'react';
import { View } from 'react-native';

import { Icon, Pill, PressableScale, Text, useTheme } from '@/ui';

import { cardView, lastActionText, refillText, villaType } from '../board';
import type { PendingSave } from '../hooks';
import { useCardDraft } from '../progress';
import type { MinibarBoard, MinibarCard } from '../schemas';

export interface MinibarCardRowProps {
  board: MinibarBoard;
  card: MinibarCard;
  /** A save of this card is waiting on the phone. */
  pending: PendingSave | null;
  online: boolean;
  /** The room has two cards: the line under the number names the area, because the heading above already says the room. */
  namesArea: boolean;
  /** Gets the row itself, so the sheet can hand screen reader focus back to it when it closes. */
  onPress: (opener: React.RefObject<View | null>) => void;
}

/** What the pill of a waiting save says: on its way, or held until the phone is back online. */
export function pendingLook(online: boolean): { label: string; icon: 'cloud-check' | 'cloud-off'; tone: 'sky' | 'coral' } {
  return online ? { label: 'Sending', icon: 'cloud-check', tone: 'sky' } : { label: 'Not sent yet', icon: 'cloud-off', tone: 'coral' };
}

/**
 * One Minibar card on the board: the room number, the kind of villa with what the card holds, the last action (what, by whom and
 * when), and the pills: the state, a note, a save that is waiting. The whole card is the button that opens the sheet.
 */
export function MinibarCardRow({ board, card: definition, pending, online, namesArea, onPress }: MinibarCardRowProps) {
  const { color, space } = useTheme();
  const own = useRef<View>(null);
  // What this phone typed over what the portal holds: the row follows the sheet while the person types.
  const draft = useCardDraft(definition.id);
  const view = useMemo(() => cardView(board, definition, draft && draft.date === board.date ? draft : null), [board, definition, draft]);
  const { card, look } = view;
  const id = `hk-minibar-card-${card.id}`;
  const line = [namesArea && card.area_label ? card.area_label : null, villaType(card.room_no), refillText(view)].filter((part): part is string => !!part).join(' · ');
  const waiting = pending ? pendingLook(online) : null;
  const last = lastActionText(view);
  // What a screen reader says for the card: the card and its state first, then the rest.
  const summary = [card.label, look.label, line, `Last: ${last}`, view.hasNote ? 'Has a note' : null, waiting ? waiting.label : null]
    .filter((part): part is string => !!part)
    .join(', ');

  return (
    <PressableScale
      ref={own}
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={summary}
      scaleTo={1}
      onPress={() => onPress(own)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, minHeight: 72 }}
    >
      <Text role="title2" tone="lagoon" style={{ minWidth: 52 }}>
        {card.room_no}
      </Text>
      <View style={{ flex: 1, gap: 3 }}>
        <Text role="subhead">
          {line}
        </Text>
        <Text testID={`${id}-last`} role="caption" tone="muted">
          {`Last: ${last}`}
        </Text>
        <View testID={`${id}-pills`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center', marginTop: 2 }}>
          <Pill testID={`${id}-status`} label={look.label} icon={look.icon} tone={look.tone} />
          {view.hasNote ? <Pill testID={`${id}-note`} label="Note" icon="pencil" tone="lagoon" /> : null}
          {waiting ? <Pill testID={`${id}-pending`} label={waiting.label} icon={waiting.icon} tone={waiting.tone} /> : null}
        </View>
      </View>
      <Icon name="chev-r" size={20} color={color.chevron} strokeWidth="strong" />
    </PressableScale>
  );
}
