import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Button, Sheet, TextArea, useTheme, type SheetProps } from '@/ui';

import { REASON_MAX, REASON_MIN, reasonFormSchema, type ReasonFormValues } from '../schemas';

export interface ReasonSheetProps {
  visible: boolean;
  /** "Qualification is locked", "Reseed the knockout games?". */
  title: string;
  /** What the server said, or what will happen. Shown under the title. */
  message?: string;
  /** The words on the button: "Override and save", "Reseed knockout". */
  confirmLabel: string;
  /** The button is red: the action cannot be undone from here. */
  destructive?: boolean;
  /**
   * A request is out: the button shows its spinner and takes no more presses, and the sheet cannot be closed until the answer
   * is in (an answer that asks for something must have a sheet to show it on).
   */
  busy?: boolean;
  /** The row or button that opened the sheet; screen reader focus returns to it when the sheet closes. */
  opener?: SheetProps['opener'];
  /** The person closed the sheet without sending. */
  onClose: () => void;
  /** The reason, trimmed: at least 5 characters. */
  onSubmit: (reason: string) => void | Promise<void>;
}

/**
 * Asks for the reason the league keeps in its change log: for an override once the knockout has begun
 * (`override_required`), and for a reseed. At least 5 characters (500 at most); the button waits until there are. The form
 * lives inside the sheet's own children (the sheet is drawn by the host at the root of the app), so it starts empty each
 * time the sheet opens.
 */
export function ReasonSheet({ visible, title, message, confirmLabel, destructive = false, busy = false, opener, onClose, onSubmit }: ReasonSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={message} detents={['fit']} opener={opener} dismissible={!busy}>
      <ReasonForm confirmLabel={confirmLabel} destructive={destructive} busy={busy} onSubmit={onSubmit} />
    </Sheet>
  );
}

function ReasonForm({
  confirmLabel,
  destructive,
  busy,
  onSubmit,
}: {
  confirmLabel: string;
  destructive: boolean;
  busy: boolean;
  onSubmit: (reason: string) => void | Promise<void>;
}) {
  const { space } = useTheme();
  const { control, handleSubmit, formState } = useForm<ReasonFormValues>({
    resolver: zodResolver(reasonFormSchema),
    mode: 'onChange',
    defaultValues: { reason: '' },
  });

  const send = handleSubmit(({ reason }) => onSubmit(reason.trim()));

  return (
    <>
      <Controller
        control={control}
        name="reason"
        render={({ field, fieldState }) => (
          <TextArea
            ref={field.ref}
            testID="league-reason-field"
            label="Reason (kept in the change log)"
            hint={`At least ${REASON_MIN} characters.`}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.isTouched ? fieldState.error?.message : undefined}
            maxLength={REASON_MAX}
            autoCapitalize="sentences"
            minHeight={88}
          />
        )}
      />
      <Button
        testID="league-reason-submit"
        label={confirmLabel}
        variant={destructive ? 'danger' : 'primary'}
        loading={busy}
        disabled={!formState.isValid || busy}
        block
        onPress={() => void send()}
        style={{ marginTop: space.xs }}
      />
    </>
  );
}
