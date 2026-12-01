import React from 'react';

import { Sheet, type SheetProps } from '@/ui';

import { addLink } from '../api';
import { linkNameSchema, type SurveyLink } from '../schemas';

import { OneFieldForm } from './OneFieldForm';

export interface LinkNameSheetProps {
  visible: boolean;
  /** The round the new link belongs to. */
  roundId: number;
  opener?: SheetProps['opener'];
  onClose: () => void;
  /** The server added the link. The screen closes the sheet and refreshes the round. */
  onAdded: (link: SurveyLink) => void;
}

/** The sheet that adds a department link to a round: one name, one button. The link is open and has its own address at once. */
export function LinkNameSheet({ visible, roundId, opener, onClose, onAdded }: LinkNameSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add a department link"
      subtitle="Each department gets its own address and QR code."
      detents={['fit']}
      opener={opener}
    >
      <OneFieldForm
        testID="link-add-form"
        label="Department name"
        submitLabel="Add link"
        rule={linkNameSchema}
        serverField="department_name"
        autoCapitalize="words"
        onSubmit={async (name) => onAdded(await addLink(roundId, name))}
      />
    </Sheet>
  );
}
