import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, LinkButton, Sheet, Text, TextArea, useTheme, type ButtonProps, type SheetProps } from '@/ui';

import { REASON_MAX, REASON_MIN } from '../../schemas';
import { reasonOk } from '../entryForm';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface ReasonPanelProps {
  /** The question over the box: "Why is it being reopened?". */
  prompt: string;
  /** The words on the button: "Reopen", "Send back", "Save change". */
  confirmLabel: string;
  /** A red button, for an act that deletes or sends back. */
  destructive?: boolean;
  /** The reason the box starts with (a refused line sent again keeps its reason). */
  initial?: string;
  /** The reason, kept by whoever shows the box: a box that is left and opened again (a panel that replaces a form) must not lose what was written. */
  value?: string;
  /** Says the reason changed while it is kept by whoever shows the box (`value`). */
  onChange?: (reason: string) => void;
  /** A spinner on the button while the call is made. */
  busy?: boolean;
  /** The reason, trimmed, once it is long enough. */
  onSubmit: (reason: string) => void;
  /** A "Back" link above the box, for a panel that replaces a form inside its sheet. */
  onBack?: () => void;
  testID?: string;
}

/** What the button says while the reason is too short. */
export const REASON_HINT = `Write at least ${REASON_MIN} characters.`;

/**
 * The reason box of food safety: one text of at least 3 characters, asked for before a recorded value is changed, a line deleted,
 * a record sent back or reopened (the website's `askReason`; the server refuses each of these without one). The button stays
 * dimmed until the reason is long enough, and says so in words.
 */
export function ReasonPanel({ prompt, confirmLabel, destructive = false, initial = '', value, onChange, busy = false, onSubmit, onBack, testID = 'fsms-reason' }: ReasonPanelProps) {
  const { space, type } = useTheme();
  const [own, setOwn] = useState(initial);
  const reason = value ?? own;
  const change = onChange ?? setOwn;
  const ready = reasonOk(reason);
  const variant: ButtonProps['variant'] = destructive ? 'danger' : 'primary';

  return (
    <View testID={testID} style={{ gap: space.md, paddingBottom: space.sm }}>
      {onBack ? <LinkButton testID={`${testID}-back`} label="Back" size="sm" accessibilityHint="Goes back to the form" onPress={onBack} style={{ alignSelf: 'flex-start' }} /> : null}
      <TextArea
        testID={`${testID}-text`}
        label={prompt}
        value={reason}
        onChange={change}
        maxLength={REASON_MAX}
        minHeight={88}
        autoFocus
      />
      <Button
        testID={`${testID}-confirm`}
        label={confirmLabel}
        variant={variant}
        icon={destructive ? 'x' : 'check'}
        block
        disabled={!ready}
        loading={busy}
        onPress={() => onSubmit(reason.trim())}
      />
      <Text role="caption" tone="muted" style={{ minHeight: type.caption.lineHeight }} accessibilityLiveRegion="polite">
        {ready ? '' : REASON_HINT}
      </Text>
    </View>
  );
}

export interface ReasonSheetProps extends Omit<ReasonPanelProps, 'onBack' | 'initial'> {
  visible: boolean;
  /** The person closed the sheet (swipe down, scrim, Close, back). Set `visible` to false here. */
  onClose: () => void;
  title: string;
  subtitle?: string;
  opener?: OpenerRef;
}

/**
 * A sheet that asks for a reason (delete a line, send a record back, reopen it). It starts empty each time it opens, so a reason
 * written for one record never reaches the next. It sends nothing: it hands `onSubmit` the reason, and the screen makes the call.
 */
export function ReasonSheet({ visible, onClose, title, subtitle, opener, ...panel }: ReasonSheetProps) {
  // The box starts over each time the sheet opens. (State adjusted while rendering, React's way to reset state when a value changes.)
  const [opening, setOpening] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOpening((count) => count + 1);
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} opener={opener} detents={['fit', 'large']}>
      <ReasonPanel key={opening} {...panel} />
    </Sheet>
  );
}
