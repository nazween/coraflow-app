import React, { useState } from 'react';
import { View } from 'react-native';

import { isApiError } from '@/lib/api';
import { useIsOnline } from '@/lib/net';
import { Banner, Button, Field, LinkButton, Sheet, Text, toast, useSheet, useTheme } from '@/ui';

import { deleteEmployee } from '../api';
import { useBlockScreenCapture } from '../hooks';
import { useRetryKey } from '../retryKey';
import { staffIdMatches } from '../schemas';

export interface DeleteTarget {
  id: number;
  name: string;
  staff_id: string;
}

export interface DeleteEmployeeSheetProps {
  visible: boolean;
  onClose: () => void;
  employee: DeleteTarget;
  /** Called after the server has deleted the person. The screen leaves the profile. */
  onDeleted: () => void;
  opener?: React.RefObject<unknown> | null;
}

/**
 * "Delete employee" as a sheet that asks for the person's staff ID. The red button stays off until what was typed is exactly
 * the staff ID, so a delete is never one tap. The delete is for good (as on the website); deactivating is the gentle choice.
 */
export function DeleteEmployeeSheet({ visible, onClose, employee, onDeleted, opener }: DeleteEmployeeSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Delete employee" subtitle={employee.name} opener={opener} detents={['fit', 'large']}>
      <DeleteForm employee={employee} onDeleted={onDeleted} />
    </Sheet>
  );
}

function DeleteForm({ employee, onDeleted }: { employee: DeleteTarget; onDeleted: () => void }) {
  useBlockScreenCapture();
  const { space } = useTheme();
  const sheet = useSheet();
  const online = useIsOnline();
  const retry = useRetryKey();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const matches = staffIdMatches(typed, employee.staff_id);

  const remove = async () => {
    if (!matches || busy || !online) return;
    setBusy(true);
    setBanner(null);
    try {
      await deleteEmployee(employee.id, typed, retry.keyFor({ id: employee.id, typed: typed.trim() }));
      toast({ message: 'Employee deleted', tone: 'success' });
      sheet.dismiss();
      onDeleted();
    } catch (error) {
      retry.settle(error);
      setBanner(isApiError(error) && error.message ? error.message : "Couldn't delete this person. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID="delete-employee-form" style={{ gap: space.md, paddingBottom: space.md }}>
      <Text role="callout" tone="muted">
        {`This deletes ${employee.name} for good and can't be undone. To go ahead, type their staff ID, ${employee.staff_id}.`}
      </Text>
      <Field
        testID="delete-confirm-staff-id"
        label="Staff ID"
        value={typed}
        onChange={setTyped}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={() => void remove()}
      />
      {banner ? <Banner tone="danger" title={banner} testID="delete-banner" /> : null}
      {!online ? (
        <Text role="caption" tone="muted" testID="delete-offline">
          You&apos;re offline. Connect to delete this person.
        </Text>
      ) : null}
      <Button
        testID="delete-submit"
        label="Delete employee"
        variant="danger"
        loading={busy}
        loadingLabel="Deleting"
        disabled={!matches || !online}
        onPress={() => void remove()}
        block
      />
      <LinkButton label="Cancel" onPress={() => sheet.dismiss()} />
    </View>
  );
}
