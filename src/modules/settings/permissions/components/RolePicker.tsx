import React, { useRef, useState } from 'react';
import type { View } from 'react-native';

import { Row, haptic, toast, type IconName } from '@/ui';

import { writeFailureMessage } from '../api';
import { roleLabel } from '../schemas';

import { ChoiceSheet } from './ChoiceSheet';
import { SavedTick, useSaveStatus } from './SavedTick';

export interface RolePickerProps {
  /** "Audit role" or "Housekeeping role": the row's title and the sheet's. */
  title: string;
  /** What the sheet says under its title. */
  subtitle?: string;
  icon?: IconName;
  /** The role the data holds now, or null for none. */
  value: string | null;
  /** The roles the server offers (`audit_roles`, `housekeeping_roles`), without "None". */
  options: readonly string[];
  disabled?: boolean;
  /** Saves the pick: resolve when the server accepted it, throw when it did not. `null` clears the role. */
  onSave: (next: string | null) => Promise<unknown>;
  testID?: string;
}

/**
 * A role picker: a row with the current role ("Viewer", or "None") that opens a sheet of the roles with "None" first. A pick
 * saves at once (spinner, then the "Saved" tick); when it fails the row keeps the old role, with an error haptic and a toast.
 */
export function RolePicker({ title, subtitle, icon, value, options, disabled = false, onSave, testID = 'role-picker' }: RolePickerProps) {
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState<{ role: string | null } | null>(null);
  const opener = useRef<View>(null);
  const save = useSaveStatus();
  const shown = wanted === null ? value : wanted.role;

  const pick = async (choice: string) => {
    setOpen(false);
    const next = choice === '' ? null : choice;
    if (next === value) return;
    setWanted({ role: next });
    const result = await save.run(() => onSave(next));
    if (!save.isMounted()) return;
    setWanted(null);
    if (!result.ok) {
      haptic('error');
      toast({ message: writeFailureMessage(result.error), tone: 'danger' });
    }
  };

  return (
    <>
      <Row
        ref={opener}
        testID={testID}
        icon={icon}
        title={title}
        value={roleLabel(shown)}
        trailing={<SavedTick status={save.status} testID={`${testID}-tick`} />}
        disabled={disabled}
        accessibilityLabel={`${title}, ${roleLabel(shown)}`}
        accessibilityHint="Choose a role"
        onPress={() => setOpen(true)}
      />
      <ChoiceSheet
        testID={`${testID}-sheet`}
        visible={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle={subtitle}
        noneLabel="None"
        options={options.map((role) => ({ value: role, label: roleLabel(role) }))}
        selected={shown ?? ''}
        onPick={(choice) => void pick(choice)}
        opener={opener}
      />
    </>
  );
}
