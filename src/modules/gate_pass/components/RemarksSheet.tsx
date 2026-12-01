import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, Sheet, TextArea, useTheme, type SheetProps } from '@/ui';

import { MAX_REMARKS } from '../schemas';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface RemarksSheetProps {
  visible: boolean;
  /** What is saved so far (the sheet opens with it), or "". */
  value: string;
  onClose: () => void;
  /** The remark, trimmed ("" for none). The owner keeps it and closes the sheet. */
  onSave: (remarks: string) => void;
  opener?: OpenerRef;
}

/**
 * A small sheet for the optional remark that goes with an approval ("Checked against the delivery note"). It only keeps the
 * words: the approval itself is sent by the Approve button of the detail, with the remark if there is one.
 */
export function RemarksSheet({ visible, value, onClose, onSave, opener }: RemarksSheetProps) {
  const { space } = useTheme();
  const [text, setText] = useState(value);

  // A sheet that opens again starts from what is saved. (State adjusted while rendering, React's way to reset state.)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setText(value);
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Add a remark"
      subtitle="It is saved with your approval and the next people can read it."
      detents={['fit']}
      opener={opener}
    >
      <View testID="gate-pass-remarks-sheet" style={{ gap: space.md, paddingBottom: space.sm }}>
        <TextArea
          testID="gate-pass-remarks"
          label="Remark (optional)"
          placeholder="For example, Checked against the delivery note."
          value={text}
          onChange={setText}
          maxLength={MAX_REMARKS}
          minHeight={88}
        />
        <Button testID="gate-pass-remarks-save" label={text.trim() === '' ? 'Done' : 'Save remark'} icon="check" block onPress={() => onSave(text.trim())} />
      </View>
    </Sheet>
  );
}
