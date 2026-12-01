/**
 * The sheet of one Minibar card: the status and what it means, the outcome chips, one stepper per item (0 to 20), the note, and Save;
 * on a card whose second refill an admin opened, a second set of steppers and its own Save; on a saved card, a read-only group with the
 * lock icon and the word "Saved"; and for a housekeeping admin, Reopen card and Open second refill.
 *
 * What is typed is kept by the draft book and sent to the portal 800 ms after the last change (`progress.ts`). A save goes through the
 * outbox with the card's version and the sheet closes: the card locks on the board as soon as the portal has it.
 */
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { formatDate } from '@/lib/format';
import {
  Banner,
  Card,
  FloatingActionBar,
  Group,
  Pill,
  Row,
  Section,
  Sheet,
  Text,
  TextArea,
  haptic,
  toast,
  useTheme,
  type BarAction,
} from '@/ui';

import { KIND_MINIBAR_SAVE, KIND_MINIBAR_SECOND } from '../../api';
import { saveBody, secondBody, sheetOf } from '../api';
import {
  canOpenSecond,
  canReopen,
  cardView,
  lastActionText,
  noticeFor,
  refillText,
  savedLine,
  savedOutcome,
  villaType,
  whoDid,
} from '../board';
import { NO_OUTBOX_MESSAGE, enqueueSave, useAdminActions, useCardEvents, type OpenerRef, type PendingSave } from '../hooks';
import { draftBook, progressLine, sheetOfProgress, useCardDraft, useProgressAutosave } from '../progress';
import { NOTES_MAX_LENGTH, type MinibarBoard, type MinibarCard, type SaveOutcome } from '../schemas';
import { ItemSteppers } from './ItemSteppers';
import { OutcomeChips } from './OutcomeChips';

/** A bar that sits in the flow at the end of the sheet: a sheet scrolls its content, so the bar cannot float over it. */
const IN_FLOW = { position: 'relative', left: 0, right: 0, bottom: 0 } as const;

const NOTHING_TO_SAVE = 'Nothing to save yet';
const NO_REFILL_SENTENCE = 'Enter at least one item, or select Items already there.';
const NO_SECOND_SENTENCE = 'Enter at least one item for the second refill.';

function noop(): void {
  // A read-only sheet keeps the same rows; its steppers are never called.
}

function totalOf(quantities: Record<string, number>): number {
  return Object.values(quantities).reduce((sum, value) => sum + value, 0);
}

export interface MinibarCardSheetProps {
  visible: boolean;
  /** The board as it is now: the card is read from it on every answer. */
  board: MinibarBoard | null;
  /** The card to show: the open one, or the one that was open while the sheet goes down. */
  card: MinibarCard | null;
  /** Grows by one every time a card is opened: the sheet starts over each time. */
  opening: number;
  pending: PendingSave | null;
  online: boolean;
  canAdmin: boolean;
  onClose: () => void;
  /** The control that opened the sheet, so screen reader focus comes back to it. */
  opener?: OpenerRef;
  testID?: string;
}

export function MinibarCardSheet({ visible, board, card, opening, pending, online, canAdmin, onClose, opener, testID = 'hk-minibar-sheet' }: MinibarCardSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={card?.label}
      subtitle={card && board ? [villaType(card.room_no), formatDate(board.date, { weekday: true, year: 'never' })].filter(Boolean).join(' · ') : undefined}
      opener={opener}
      detents={['large']}
      accessibilityLabel="Minibar card"
    >
      {board && card ? (
        <SheetBody key={`${card.id}:${opening}`} board={board} card={card} pending={pending} online={online} canAdmin={canAdmin} onClose={onClose} testID={testID} />
      ) : null}
    </Sheet>
  );
}

interface SheetBodyProps {
  board: MinibarBoard;
  card: MinibarCard;
  pending: PendingSave | null;
  online: boolean;
  canAdmin: boolean;
  onClose: () => void;
  testID: string;
}

function SheetBody({ board, card, pending, online, canAdmin, onClose, testID }: SheetBodyProps) {
  const { space } = useTheme();
  const itemKeys = useMemo(() => board.items.map((item) => item.key), [board.items]);

  // The card as it is now: what this phone typed over what the portal holds.
  const draft = useCardDraft(card.id);
  const view = useMemo(() => cardView(board, card, draft && draft.date === board.date ? draft : null), [board, card, draft]);
  const from = useMemo(() => sheetOfProgress(board.progress[card.id], itemKeys), [board.progress, card.id, itemKeys]);
  const autosave = useProgressAutosave({ card: card.id, date: board.date, itemKeys, from });
  const log = useCardEvents(board.date);

  // The outcome a save will store. It is kept with the card's draft, like the quantities and the note, so it is still chosen when
  // the card is opened again without saving. It is a choice until Save: on the website an outcome button saves at once.
  const outcome = autosave.draft.outcome;
  const [saving, setSaving] = useState<'standard' | 'second' | null>(null);
  const { busy, ask } = useAdminActions();

  const waiting = pending !== null;
  const locked = view.locked;
  // A refill is counted; the four other outcomes are saved without quantities.
  const counted = outcome === 'refill';
  const standardTotal = view.total;
  const secondOpen = view.second.open && !view.second.saved;
  const secondShown = view.second.open || view.second.saved;
  const secondTotal = totalOf(autosave.second_items);
  const canSaveStandard = !locked && !waiting && (!counted || standardTotal > 0);
  const canSaveSecond = secondOpen && !waiting && secondTotal > 0;

  const count = (key: string, value: number) => {
    autosave.setItems({ ...autosave.items, [key]: value });
    log(card.id, { action: 'step', itemKey: key, quantity: value });
  };
  const countSecond = (key: string, value: number) => {
    autosave.setSecondItems({ ...autosave.second_items, [key]: value });
  };
  const choose = (next: SaveOutcome) => {
    draftBook.choose(card.id, next);
    log(card.id, { action: 'outcome', outcome: next });
  };
  const reset = () => {
    autosave.setItems(sheetOf({}, itemKeys));
    log(card.id, { action: 'reset' });
  };
  const setNotes = (notes: string) => {
    autosave.setNotes(notes.slice(0, NOTES_MAX_LENGTH));
  };

  const save = async (which: 'standard' | 'second') => {
    if (saving !== null) return;
    setSaving(which);
    try {
      // What is still waiting (a note, the last taps) is sent now, but the save does not wait for it: that is a live request, and on
      // a weak signal it could hold the button for the client's whole timeout, or never queue the save if the app is closed meanwhile.
      // The save carries its own quantities, the portal ignores quantities auto-saved after the lock, and a note that does not get
      // through stays waiting in the draft and is sent later.
      void autosave.flush();
      const version = view.version;
      const body =
        which === 'standard'
          ? saveBody({ outcome, items: autosave.items, date: board.date, version, itemKeys })
          : secondBody({ items: autosave.second_items, date: board.date, version: version ?? 0, itemKeys });
      const queued = await enqueueSave(which === 'standard' ? KIND_MINIBAR_SAVE : KIND_MINIBAR_SECOND, card.id, body);
      if (!queued) {
        toast({ message: NO_OUTBOX_MESSAGE, tone: 'danger' });
        return;
      }
      haptic('success');
      onClose();
    } catch {
      toast({ message: NO_OUTBOX_MESSAGE, tone: 'danger' });
    } finally {
      setSaving(null);
    }
  };

  // What an admin may do here. Both work only online and ask first (useAdminActions).
  const reopen: BarAction | null =
    canAdmin && canReopen(view)
      ? { label: 'Reopen card', icon: 'undo', variant: 'secondary', loading: busy === 'reopen', disabled: busy !== null && busy !== 'reopen', onPress: () => ask('reopen', view, board.date) }
      : null;
  const openSecond: BarAction | null =
    canAdmin && canOpenSecond(view)
      ? { label: 'Open second refill', icon: 'plus', variant: 'secondary', loading: busy === 'open-second', disabled: busy !== null && busy !== 'open-second', onPress: () => ask('open-second', view, board.date) }
      : null;

  // The bar: the second refill's Save while it is open, else the card's Save while it is open, else (an admin) the admin actions.
  let primary: BarAction | null = null;
  let secondary: BarAction | null = null;
  let adminOnly = false;
  if (secondShown && !view.second.saved && waiting) {
    // The second refill's save waits on the phone: there is nothing to save, only (an admin) the card to reopen.
    primary = reopen;
  } else if (secondShown && !view.second.saved) {
    primary = {
      label: canSaveSecond ? 'Save second refill' : NOTHING_TO_SAVE,
      icon: 'check',
      disabled: !canSaveSecond,
      loading: saving === 'second',
      loadingLabel: 'Saving…',
      onPress: () => void save('second'),
    };
    secondary = reopen;
  } else if (!locked) {
    if (!waiting) {
      primary = {
        label: canSaveStandard ? 'Save' : NOTHING_TO_SAVE,
        icon: 'check',
        disabled: !canSaveStandard,
        loading: saving === 'standard',
        loadingLabel: 'Saving…',
        onPress: () => void save('standard'),
      };
      secondary = { label: 'Reset to 0', icon: 'refresh', variant: 'secondary', disabled: standardTotal === 0 || saving !== null, onPress: reset };
    }
  } else {
    primary = openSecond ?? reopen;
    secondary = openSecond ? reopen : null;
    adminOnly = true;
  }

  // Nothing is asked of a card whose save is on its way, so it gets no hint either.
  const hint = waiting ? null : secondOpen && secondTotal === 0 ? NO_SECOND_SENTENCE : !locked && counted && standardTotal === 0 ? NO_REFILL_SENTENCE : null;
  const bar = primary ? (
    <FloatingActionBar testID={`${testID}-bar`} style={IN_FLOW} primary={primary} secondary={secondary ?? undefined} />
  ) : null;
  const chosen: SaveOutcome = locked ? savedOutcome(view.entry) : outcome;

  return (
    <View testID={testID} style={{ gap: space.xs, paddingBottom: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Pill testID={`${testID}-status`} label={view.look.label} icon={view.look.icon} tone={view.look.tone} />
        <Text role="caption" tone="muted">
          {`Last: ${lastActionText(view)}`}
        </Text>
      </View>
      <Text testID={`${testID}-notice`} role="subhead" tone="muted">
        {noticeFor(view, { admin: canAdmin })}
      </Text>
      {waiting ? (
        <Banner
          testID={`${testID}-pending`}
          tone="warn"
          busy={online}
          title={online ? 'Sending…' : 'Not sent yet'}
          message={online ? 'The card locks as soon as the portal has it.' : 'It sends when you are back online.'}
        />
      ) : null}

      <Group>
        <Section title="Outcome" />
        <Card padded>
          <OutcomeChips value={chosen} onChange={choose} disabled={locked || waiting} />
        </Card>
      </Group>

      {locked ? (
        <Group testID={`${testID}-locked`}>
          <Section title="Saved" />
          <Card>
            <Row icon="lock" title="Saved" subtitle={savedLine(view)} value={refillText(view)} />
            {/* The saved fill stays visible, also while its second refill is open or saved. */}
            {view.entry?.outcome === 'refill' ? (
              <ItemSteppers items={board.items} quantities={view.items} disabled onCount={noop} testID={`hk-minibar-item-${card.id}`} />
            ) : null}
          </Card>
        </Group>
      ) : (
        <Group>
          <Section title="Minibar refill" aside={`Total ${standardTotal}`} />
          <Card>
            <ItemSteppers
              items={board.items}
              quantities={autosave.items}
              disabled={waiting || !counted}
              onCount={count}
              testID={`hk-minibar-item-${card.id}`}
            />
          </Card>
        </Group>
      )}

      {adminOnly ? bar : null}

      {secondShown ? (
        <Group testID={`hk-minibar-second-${card.id}`}>
          <Section title="Second refill" aside={view.second.saved ? undefined : `Total ${secondTotal}`} />
          <Card>
            <Row
              icon={view.second.saved ? 'check' : 'plus'}
              title={view.second.saved ? 'Second refill saved' : 'Second refill open'}
              subtitle={
                view.second.saved
                  ? [whoDid('Saved', view.second.saved_by, view.second.saved_at), 'It is locked. A housekeeping admin can reopen the card.'].join(' · ')
                  : [whoDid('Opened', view.second.opened_by, view.second.opened_at), 'Fill it once. It locks when saved.'].join(' · ')
              }
            />
            {/* A card with a second refill shows two steppers per item: the second set says which sheet it is. */}
            <ItemSteppers
              items={board.items}
              sheet="second refill"
              quantities={view.second.saved ? view.second.items : autosave.second_items}
              disabled={!secondOpen || waiting}
              onCount={countSecond}
              testID={`hk-minibar-second-item-${card.id}`}
            />
          </Card>
        </Group>
      ) : null}

      <Group>
        <Section title="Notes" />
        <Card padded>
          <TextArea
            testID="hk-minibar-notes"
            label="Notes"
            placeholder="Anything the housekeeping team should know about this minibar"
            value={autosave.notes}
            onChange={setNotes}
            maxLength={NOTES_MAX_LENGTH}
            minHeight={96}
            hint={progressLine(autosave.draft, online)}
          />
          <Text role="caption" tone="muted" tabular accessibilityLabel={`${autosave.notes.length} of ${NOTES_MAX_LENGTH} characters`} style={{ marginTop: space.xs }}>
            {`${autosave.notes.length} / ${NOTES_MAX_LENGTH}`}
          </Text>
        </Card>
      </Group>

      {hint ? (
        <Text testID={`${testID}-hint`} role="subhead" tone="coralInk" style={{ marginHorizontal: space.xs }}>
          {hint}
        </Text>
      ) : null}
      {adminOnly ? null : bar}
    </View>
  );
}
