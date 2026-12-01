import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Sheet, useTheme, type SheetProps } from '@/ui';

import { GUEST_NAME_MAX, ORGANIZATION_MAX, guestProblem, type GuestInput } from '../schemas';

export interface GuestSheetProps {
  visible: boolean;
  /** Set `visible` to false here. It runs after Add and when the person dismisses the sheet. */
  onClose: () => void;
  /** The guest was entered and is valid. The owner adds them (and closes the sheet through `onClose`, which runs after this). */
  onAdd: (guest: GuestInput) => void;
  opener?: SheetProps['opener'];
  testID?: string;
}

/**
 * "Add a guest": a person who has no account (a visitor, someone from another resort). The name is required; the organisation is
 * optional. A guest takes a place like anybody else.
 */
export function GuestSheet({ visible, onClose, onAdd, opener, testID = 'trip-guest-sheet' }: GuestSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Add a guest" subtitle="A guest takes a place like anyone else." detents={['fit']} opener={opener}>
      <GuestForm onAdd={onAdd} onClose={onClose} testID={testID} />
    </Sheet>
  );
}

/** The form. It is the sheet's content, so it starts empty each time the sheet opens. */
function GuestForm({ onAdd, onClose, testID }: { onAdd: (guest: GuestInput) => void; onClose: () => void; testID: string }) {
  const { space } = useTheme();
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [problem, setProblem] = useState<ReturnType<typeof guestProblem>>(null);

  const add = () => {
    const found = guestProblem({ name, organization });
    setProblem(found);
    if (found) return;
    onAdd({ name: name.trim(), organization: organization.trim() });
    onClose();
  };

  return (
    <View testID={testID} style={{ gap: space.sm }}>
      <Field
        testID={`${testID}-name`}
        label="Name"
        value={name}
        onChange={setName}
        error={problem?.name}
        maxLength={GUEST_NAME_MAX + 20}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <Field
        testID={`${testID}-organization`}
        label="Organisation (optional)"
        value={organization}
        onChange={setOrganization}
        error={problem?.organization}
        maxLength={ORGANIZATION_MAX + 20}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={add}
      />
      <Button testID={`${testID}-add`} label="Add guest" icon="plus" block onPress={add} />
    </View>
  );
}
