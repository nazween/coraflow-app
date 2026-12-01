import React, { useEffect, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm, useWatch } from 'react-hook-form';

import { isApiError } from '@/lib/api';
import { useIsOnline, requireOnline } from '@/lib/net';
import { Button, Field, Sheet, errorSentence, haptic, toast, useTheme, type ErrorLike, type SheetProps } from '@/ui';

import { addDepartment, isDuplicateName, renameDepartment } from '../api';
import {
  MESSAGE_NAME_TAKEN,
  departmentFormSchema,
  type Department,
  type DepartmentFormValues,
  type RenamedDepartment,
} from '../schemas';

export interface DepartmentSheetProps {
  visible: boolean;
  /** The department to rename, or null to add a new one. */
  department: Department | null;
  /** The control that opened the sheet; screen reader focus returns to it. */
  opener?: SheetProps['opener'];
  /** The person closed the sheet without saving. */
  onClose: () => void;
  /** The server added the department. The screen closes the sheet. */
  onAdded: (department: Department) => void;
  /** The server renamed it. The screen closes the sheet and, when people still carry the old name, says so. */
  onRenamed: (renamed: RenamedDepartment) => void;
  /** The server no longer has the department being renamed (someone else deleted it). */
  onGone?: () => void;
  /**
   * The server said the name exists already. The list behind the sheet may be missing it (an earlier add that went
   * through but whose answer was lost), so the screen refreshes it.
   */
  onDuplicate?: () => void;
}

/**
 * The sheet that adds or renames a department: one field and one button. It needs a connection (the button is grey
 * while offline). A name that exists already shows "That department already exists" under the field; any other
 * refusal is a toast. The form lives inside the sheet's own children, because the sheet is drawn by the host at the
 * root of the app and a form provider placed in the screen would not reach it.
 */
export function DepartmentSheet({
  visible,
  department,
  opener,
  onClose,
  onAdded,
  onRenamed,
  onGone,
  onDuplicate,
}: DepartmentSheetProps) {
  const renaming = department !== null;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={renaming ? 'Rename department' : 'Add a department'}
      subtitle={
        renaming
          ? 'People keep their current department until you update their profiles.'
          : 'It will appear in the department lists of the staff forms.'
      }
      detents={['fit']}
      opener={opener}
    >
      <DepartmentForm
        department={department}
        onAdded={onAdded}
        onRenamed={onRenamed}
        onGone={onGone}
        onDuplicate={onDuplicate}
      />
    </Sheet>
  );
}

interface DepartmentFormProps {
  department: Department | null;
  onAdded: (department: Department) => void;
  onRenamed: (renamed: RenamedDepartment) => void;
  onGone?: () => void;
  onDuplicate?: () => void;
}

function DepartmentForm({ department, onAdded, onRenamed, onGone, onDuplicate }: DepartmentFormProps) {
  const online = useIsOnline();
  const { space } = useTheme();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const { control, handleSubmit, setError, clearErrors } = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentFormSchema),
    defaultValues: { name: department?.name ?? '' },
  });

  // Renaming to the very same text changes nothing, so the button waits for a different name.
  const typed = useWatch({ control, name: 'name' });
  const unchanged = department !== null && typed.trim() === department.name;

  /** Validates the name, sends it, and puts every refusal where the person can see it. */
  const save = handleSubmit(async ({ name }) => {
    try {
      if (department) onRenamed(await renameDepartment(department.id, name));
      else onAdded(await addDepartment(name));
    } catch (error) {
      if (isDuplicateName(error)) {
        setError('name', { type: 'server', message: MESSAGE_NAME_TAKEN });
        onDuplicate?.();
        return;
      }
      if (isApiError(error) && error.isValidation() && error.fieldError('name')) {
        setError('name', { type: 'server', message: error.fieldError('name') });
        return;
      }
      if (isApiError(error) && error.isNotFound() && department) {
        toast({ message: 'That department was already removed.', tone: 'info' });
        onGone?.();
        return;
      }
      haptic('error');
      toast({ message: errorSentence(error as ErrorLike), tone: 'danger' });
    }
  });

  /** One request at a time: a second press while the first is out sends nothing. */
  const run = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await save();
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  /** Every way to send (the button and the Return key) asks for the connection at the moment of the press. */
  const send = () => {
    requireOnline(() => void run(), { toast });
  };

  return (
    <>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => (
          <Field
            ref={field.ref}
            testID="department-name-field"
            label="Department name"
            value={field.value}
            onChange={(text) => {
              clearErrors('name');
              field.onChange(text);
            }}
            onBlur={field.onBlur}
            error={fieldState.error?.message}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={send}
          />
        )}
      />
      <Button
        testID="department-save"
        label={department ? 'Save name' : 'Add department'}
        loading={busy}
        loadingLabel="Saving…"
        disabled={!online || unchanged}
        block
        onPress={send}
        style={{ marginTop: space.xs }}
      />
    </>
  );
}
