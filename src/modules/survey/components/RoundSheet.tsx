import React from 'react';

import { Sheet, type SheetProps } from '@/ui';

import { createRound } from '../api';
import { roundTitleSchema, type Round } from '../schemas';

import { OneFieldForm } from './OneFieldForm';

export interface RoundSheetProps {
  visible: boolean;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  /** The person closed the sheet without saving. */
  onClose: () => void;
  /** The server started the round. The screen closes the sheet and opens the round. */
  onCreated: (round: Round) => void;
}

/** The sentence under the title of the sheet: what a new round starts with. */
export const NEW_ROUND_NOTE = 'Department links are copied from the last round.';

/** The sheet of the "+" button: a title, one button, and the note about where the department links come from. */
export function RoundSheet({ visible, opener, onClose, onCreated }: RoundSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="New round" subtitle={NEW_ROUND_NOTE} detents={['fit']} opener={opener}>
      <OneFieldForm
        testID="round-form"
        label="Title"
        submitLabel="Start round"
        rule={roundTitleSchema}
        serverField="title"
        onSubmit={async (title) => onCreated(await createRound(title))}
      />
    </Sheet>
  );
}
