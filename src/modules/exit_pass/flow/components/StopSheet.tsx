import React from 'react';

import { RejectSheet, type RejectSheetProps } from '@/features/workflow';

/** The chips of the gate's "Stop" sheet. A reason is required, and the note under the chips is free text. */
export const STOP_REASONS = ['Not the person on the pass', 'Pass looks changed', 'Not allowed to leave today', 'Other'] as const;

export interface StopSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The reason, "<chip>" or "<chip>: <note>". */
  onSubmit: (reason: string) => void;
  /** Who is being stopped, for the line under the title. */
  name?: string;
  opener?: RejectSheetProps['opener'];
  testID?: string;
}

/** The reject sheet in the gate's words: the guard picks why the person is stopped and may write a note. */
export function StopSheet({ visible, onClose, onSubmit, name, opener, testID = 'exit-pass-stop-sheet' }: StopSheetProps) {
  return (
    <RejectSheet
      testID={testID}
      visible={visible}
      onClose={onClose}
      opener={opener}
      title="Stop this person?"
      subtitle={name ? `${name} will not be let through. Your reason is saved with the pass.` : 'They will not be let through. Your reason is saved with the pass.'}
      noteLabel="Note (optional)"
      notePlaceholder="Say what you saw."
      confirmLabel="Stop at the gate"
      reasons={STOP_REASONS}
      onSubmit={({ reason }) => onSubmit(reason)}
    />
  );
}
