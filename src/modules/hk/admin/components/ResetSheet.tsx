import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, ChipGroup, Sheet, TextArea, Text, confirm, useTheme } from '@/ui';

import { failureSentence, isHandledElsewhere, type AdminWrites, type WriteOutcome } from '../hooks';
import { RESET_REASON_MAX, collapseReason, resetReasonError, type ResetAnswer, type ResetTarget } from '../schemas';

export interface ResetSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The services of the day Reset may take back. */
  targets: readonly ResetTarget[];
  /** The id to preselect (the current service of the day). */
  selectedId: number;
  /** A sentence when the current service has no visit yet. */
  note: string | null;
  roomNo: string;
  writes: AdminWrites;
  /** The service was reset: the answer names the day to go back to. */
  onReset: (answer: ResetAnswer, target: ResetTarget) => void;
}

/**
 * Reset service (HK-16): the sheet behind the destructive row of the editor. It says what a reset does, lets the person pick which
 * service of the day when there are two, asks for a reason of 3 to 200 characters, and only then asks the question (`confirm()`). The
 * sheet stays open while the reset is on its way: a refusal is shown in it, with the reason still there.
 */
export function ResetSheet({ visible, onClose, targets, selectedId, note, roomNo, writes, onReset }: ResetSheetProps) {
  const { space } = useTheme();
  const [picked, setPicked] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<View>(null);

  // Every opening starts clean: the service preselected, no reason, no failure.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPicked(null);
      setReason('');
      setError(null);
    }
  }

  const target = targets.find((item) => item.id === picked) ?? targets.find((item) => item.id === selectedId) ?? targets[0] ?? null;
  const reasonError = resetReasonError(reason);
  const busy = writes.busy;
  const canReset = target !== null && reasonError === null && !busy;

  const run = async () => {
    if (!target || !canReset) return;
    const yes = await confirm({
      title: `Reset the ${target.label.toLowerCase()} service of room ${roomNo}?`,
      message: 'The visit, its counters and its flags are archived with your name and the reason, then removed. The room can be serviced again.',
      confirmLabel: 'Reset',
      destructive: true,
      opener: confirmRef,
    });
    if (!yes) return;
    setError(null);
    const outcome: WriteOutcome<ResetAnswer> = await writes.reset(target.id, collapseReason(reason));
    if (!outcome.ok) {
      if (!outcome.skipped && !isHandledElsewhere(outcome.error)) setError(failureSentence(outcome.error));
      return;
    }
    onReset(outcome.value, target);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Reset service" subtitle={`Room ${roomNo}`} detents={['fit']}>
      <View testID="hk-admin-reset-sheet" style={{ gap: space.md }}>
        <Text role="subhead">
          Takes a service of this room back so it can be serviced again. The visit, its counters and its flags are archived with your name and the reason, then removed.
        </Text>
        {targets.length > 1 ? (
          <>
            <ChipGroup
              testID="hk-admin-reset-target"
              accessibilityLabel="Service to reset"
              options={targets.map((item) => ({ value: String(item.id), label: `${item.label} · ${item.outcome_label}` }))}
              value={target ? String(target.id) : null}
              onChange={(value) => setPicked(Number(value))}
            />
            {targets.some((item) => item.current) ? (
              <Text role="caption" tone="muted">
                The current service of the day is chosen first.
              </Text>
            ) : null}
          </>
        ) : target ? (
          <Text role="subhead">{`${target.label} service · ${target.outcome_label}`}</Text>
        ) : null}
        {note ? <Banner tone="warn" icon="alert" title={note} /> : null}
        <TextArea
          testID="hk-admin-reset-reason"
          label="Reason (required)"
          value={reason}
          onChange={setReason}
          maxLength={RESET_REASON_MAX}
          placeholder="Why is this service being reset?"
          hint={`${collapseReason(reason).length} of ${RESET_REASON_MAX} characters`}
          error={reason === '' ? undefined : (reasonError ?? undefined)}
        />
        {error ? (
          <Banner testID="hk-admin-reset-error" tone="danger" icon="alert" title="The service was not reset" message={error} />
        ) : null}
        <View ref={confirmRef}>
          <Button testID="hk-admin-reset-confirm" label="Reset service" variant="danger" block disabled={!canReset} loading={busy} loadingLabel="Resetting" onPress={() => void run()} />
        </View>
        <Button testID="hk-admin-reset-cancel" label="Keep the visit" variant="secondary" block disabled={busy} onPress={onClose} />
      </View>
    </Sheet>
  );
}
