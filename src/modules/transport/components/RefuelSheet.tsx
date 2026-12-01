import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { DateField, isMonthKey, monthBounds } from '@/features/opskit';
import { useIsOnline } from '@/lib/net';
import { Button, Field, Sheet, Text, toast, useTheme } from '@/ui';

import { monthTitle } from '../api';
import { emptyRefuelFormValues, refuelBody, refuelFormSchemaOf, type RefuelFormValues } from '../schemas';
import { forgetEntry, queueRefuel, useBindTransportClient } from '../outbox';

export const REFUEL_SAVED_OFFLINE = "Saved on this phone. It sends when you're back online.";

/** A refused refuel the sheet is opened to fix: what was queued, and the entry it replaces when the new one is saved. */
export interface RefuelFix {
  entryId: string;
  values: RefuelFormValues;
}

export interface RefuelSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The month the refuel belongs to, "YYYY-MM". The date stays inside it. */
  month: string;
  /** The first and the last day the date may be, "YYYY-MM-DD". Default: the month's own bounds. A day outside them is refused. */
  minDate?: string;
  maxDate?: string;
  /** The day the date starts on, "YYYY-MM-DD". The screen gives a day of `month`, so the date never starts outside it. */
  today: string;
  /** A refuel to fix: the sheet starts from what was queued. */
  fix?: RefuelFix | null;
  /** A ref to the button that opened the sheet, so screen reader focus goes back to it when it closes. */
  opener?: React.RefObject<View | null>;
}

/**
 * The refuel sheet (TRN-06): the date, the requested and the actual litres (both needed, the actual litres above 0) and the remarks.
 * The refuel belongs to the month on screen: the date starts on a day of it (`today`) and a day outside it is refused.
 * The form refuses what the server would refuse before anything is queued, then the refuel goes through the outbox
 * (`refuel.create`): it is sent at once with a connection, and as soon as the phone is back online without one. Whether the litres
 * fit the tank is the server's check: its sentence comes back on the row and as a toast (`outbox.ts`).
 */
export function RefuelSheet({ visible, onClose, month, minDate, maxDate, today, fix, opener }: RefuelSheetProps) {
  const { space } = useTheme();
  // A refuel belongs to the month on screen, so its date stays inside that month.
  const bounds = isMonthKey(month) ? monthBounds(month) : null;
  const first = minDate ?? bounds?.start;
  const last = maxDate ?? bounds?.end;

  // Every opening starts a clean form: the content is keyed by the number of times the sheet was opened.
  const [openings, setOpenings] = useState(0);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (visible && !wasOpen.current) setOpenings((count) => count + 1);
    wasOpen.current = visible;
  }, [visible]);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={fix ? 'Fix this refuel' : 'Add a refuel'}
      subtitle={`The litres go into the tank for ${monthTitle(month)}.`}
      detents={['fit', 'large']}
      opener={opener}
    >
      <View testID="transport-refuel-sheet" style={{ gap: space.md }}>
        {/* A new key for each opening and for each refuel to fix, so the form always starts clean. */}
        <RefuelForm
          key={`${openings}-${fix?.entryId ?? 'new'}`}
          minDate={first}
          maxDate={last}
          today={today}
          fix={fix ?? null}
          onDone={onClose}
        />
      </View>
    </Sheet>
  );
}

interface RefuelFormProps {
  minDate?: string;
  maxDate?: string;
  today: string;
  fix: RefuelFix | null;
  onDone: () => void;
}

function RefuelForm({ minDate, maxDate, today, fix, onDone }: RefuelFormProps) {
  const client = useBindTransportClient();
  const online = useIsOnline();
  const { space } = useTheme();

  // The form starts from what it was given once.
  const defaults = useMemo<RefuelFormValues>(() => fix?.values ?? emptyRefuelFormValues(today), [fix, today]);
  // The month the sheet names, so a day outside it is refused under the date before anything is queued.
  const schema = useMemo(() => refuelFormSchemaOf(minDate, maxDate), [minDate, maxDate]);
  const form = useForm<RefuelFormValues>({ resolver: zodResolver(schema), defaultValues: defaults, mode: 'onSubmit', reValidateMode: 'onChange' });
  const { control, handleSubmit, formState } = form;
  const [busy, setBusy] = useState(false);
  // Set once the refuel is stored on the phone. The sheet is then on its way out, and a press during the closing animation queues nothing.
  const [stored, setStored] = useState(false);
  // A press is being dealt with: validation, then the store.
  const pressing = useRef(false);

  /** Checks what was typed and stores the refuel on the phone. */
  const save = handleSubmit(async (values) => {
    const entryId = await queueRefuel(client, refuelBody(values));
    // The phone could not save it: the toast has said so; the sheet stays open to try again.
    if (entryId === null) return;
    // The refuel that was refused is replaced by this one.
    if (fix) await forgetEntry(fix.entryId);
    if (!online) toast({ message: REFUEL_SAVED_OFFLINE, tone: 'info', icon: 'cloud-off' });
    setStored(true);
    onDone();
  });

  /** One press of Save: a second press while the first is still running starts nothing. */
  const press = (): void => {
    if (pressing.current || stored) return;
    pressing.current = true;
    setBusy(true);
    void save().finally(() => {
      pressing.current = false;
      setBusy(false);
    });
  };

  const errorOf = (name: keyof RefuelFormValues) => {
    const error = formState.errors[name];
    return typeof error?.message === 'string' ? error.message : undefined;
  };

  return (
    <View style={{ gap: space.sm }} testID="transport-refuel-form">
      {!online ? (
        <Text role="caption" tone="muted" testID="transport-refuel-offline">
          You&apos;re offline. The refuel is saved on this phone and sends when you&apos;re back online.
        </Text>
      ) : null}
      <Controller
        control={control}
        name="date"
        render={({ field }) => (
          <DateField
            ref={field.ref}
            testID="transport-refuel-date"
            label="Date"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={errorOf('date')}
            minDate={minDate}
            maxDate={maxDate}
          />
        )}
      />
      <Controller
        control={control}
        name="requested_amount"
        render={({ field }) => (
          <Field
            ref={field.ref}
            testID="transport-refuel-requested"
            label="Requested litres"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={errorOf('requested_amount')}
            keyboardType="decimal-pad"
            autoComplete="off"
            textContentType="none"
            returnKeyType="next"
          />
        )}
      />
      <Controller
        control={control}
        name="actual_amount"
        render={({ field }) => (
          <Field
            ref={field.ref}
            testID="transport-refuel-actual"
            label="Actual litres"
            hint="What went into the tank."
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={errorOf('actual_amount')}
            keyboardType="decimal-pad"
            autoComplete="off"
            textContentType="none"
            returnKeyType="next"
          />
        )}
      />
      <Controller
        control={control}
        name="remarks"
        render={({ field }) => (
          <Field
            ref={field.ref}
            testID="transport-refuel-remarks"
            label="Remarks"
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            error={errorOf('remarks')}
            maxLength={520}
            autoComplete="off"
            textContentType="none"
            returnKeyType="done"
          />
        )}
      />
      <Button testID="transport-refuel-save" label={fix ? 'Send again' : 'Save refuel'} block loading={busy} onPress={press} />
    </View>
  );
}
