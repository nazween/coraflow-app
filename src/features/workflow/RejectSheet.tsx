import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, ChipGroup, Sheet, Text, TextArea, haptic, useTheme, type SheetProps } from '@/ui';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** The words under the button while no reason is chosen (the mockup's ".rj-hint"). */
export const REJECT_HINT = 'Choose a reason to continue.';

export interface RejectResult {
  /** The chosen chip, or "<chip>: <note>" when the person wrote a note. */
  reason: string;
}

export interface RejectSheetProps {
  visible: boolean;
  /**
   * The person closed the sheet (swipe down, scrim, Close, back). Set `visible` to false here. Closing it yourself
   * (after `onSubmit`) does not call this.
   */
  onClose: () => void;
  /** The person pressed the danger button with a reason. Send the reject (through `useUndoableAction`) and close the sheet. */
  onSubmit: (result: RejectResult) => void;
  /** The reason chips, in order: ["Short-staffed", "Clashes with roster", "Need more detail", "Other"]. */
  reasons: readonly string[];
  /** The headline. Default "Reject this request?" */
  title?: string;
  /** The line under it: "Alex will see your reason in CoraFlow." */
  subtitle?: string;
  /** The label of the note field. Default "Note (optional)". */
  noteLabel?: string;
  /** The grey words in the empty note field. Default "For example, a date that works better." */
  notePlaceholder?: string;
  /** The words on the danger button. Default "Reject". */
  confirmLabel?: string;
  /** A spinner on the danger button while the write is saved. */
  busy?: boolean;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: OpenerRef;
  testID?: string;
}

/** "<chip>" or "<chip>: <note>" (the note trimmed; a note of only spaces counts as none). */
export function rejectReasonText(chip: string, note: string): string {
  const text = note.trim();
  return text === '' ? chip : `${chip}: ${text}`;
}

/**
 * The mockup's reject sheet: reason chips, an optional note and a danger button that stays disabled, with the hint
 * "Choose a reason to continue.", until a reason is chosen. It is a `Sheet` at the fit detent (it can be dragged up to
 * large), so the button sits above the home indicator (review C2). It closes by swipe down, scrim tap or Close, and screen
 * reader focus returns to `opener`. Pressing the button plays a haptic `warning` and calls `onSubmit({reason})`.
 *
 * The choices are kept here, in the owner of the sheet, and drawn by the sheet host; they start empty each time it opens.
 */
export function RejectSheet({
  visible,
  onClose,
  onSubmit,
  reasons,
  title = 'Reject this request?',
  subtitle,
  noteLabel = 'Note (optional)',
  notePlaceholder = 'For example, a date that works better.',
  confirmLabel = 'Reject',
  busy = false,
  opener,
  testID = 'reject-sheet',
}: RejectSheetProps) {
  const { space, type } = useTheme();
  const [chip, setChip] = useState<string | null>(null);
  const [note, setNote] = useState('');

  // A sheet that opens again starts empty: a reason chosen for the last person must not carry over. (State adjusted while
  // rendering, React's way to reset state when a value changes.)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setChip(null);
      setNote('');
    }
  }

  const ready = chip !== null;
  const submit = () => {
    if (chip === null || busy) return;
    haptic('warning');
    onSubmit({ reason: rejectReasonText(chip, note) });
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} opener={opener} detents={['fit', 'large']}>
      <View testID={testID} style={{ gap: space.md, paddingBottom: space.sm }}>
        <View style={{ gap: space.sm }}>
          <Text role="caption" tone="muted">
            Reason
          </Text>
          <ChipGroup
            accessibilityLabel="Reason"
            options={reasons.map((reason) => ({ value: reason, label: reason }))}
            value={chip}
            onChange={setChip}
            testID={`${testID}-reasons`}
          />
        </View>
        <TextArea testID={`${testID}-note`} label={noteLabel} placeholder={notePlaceholder} value={note} onChange={setNote} minHeight={64} />
        <View style={{ gap: space.sm }}>
          <Button
            testID={`${testID}-confirm`}
            variant="danger"
            icon="x"
            label={confirmLabel}
            disabled={!ready}
            loading={busy}
            block
            onPress={submit}
          />
          <Text role="caption" tone="muted" style={{ minHeight: type.caption.lineHeight }} accessibilityLiveRegion="polite">
            {ready ? '' : REJECT_HINT}
          </Text>
        </View>
      </View>
    </Sheet>
  );
}
