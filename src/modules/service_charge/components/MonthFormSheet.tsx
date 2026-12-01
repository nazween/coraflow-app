import React, { useRef, useState, type ComponentProps } from 'react';
import { Keyboard, View } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { MonthStepper, monthLabel } from '@/features/opskit';
import { applyFieldErrors } from '@/features/workflow';
import { useIsOnline } from '@/lib/net';
import { Button, Card, Field, Icon, Row, Sheet, TextArea, Text, confirm, errorSentence, haptic, toast, useTheme, type ErrorLike } from '@/ui';

import { amountPrefix } from '../format';
import { isHandledElsewhere, type KnownMonths, type MonthWrites, type WriteOutcome } from '../hooks';
import { FORM_FIELDS, NOTES_MAX, monthFormSchema, type ManagedMonth, type MonthFormValues } from '../schemas';

export const NOTIFY_LINE = 'Everyone gets a notification when the amount changes';
export const SAVED = 'Saved';
/** The website's sentence under its one form, in the app's words: saving a month that is recorded changes it and adds no second one. */
export const REPLACE_SENTENCE = 'Saving a month that is already recorded replaces its amount and notes.';

export interface MonthFormSheetProps {
  visible: boolean;
  /**
   * The month being changed: the form opens on it and the month cannot be moved, because saving another month from here would
   * leave this one as it is. Null to add a month: the month stepper is shown and starts on `startMonth`.
   */
  month: string | null;
  /** Where the month stepper starts when a month is added: this month, as the website's form does. */
  startMonth: string;
  /** The months the manage list has loaded, and what they prove about a month that is in none of them (see `knowMonths`). */
  known: KnownMonths;
  /** The currency of the amounts on screen: it goes before the digits of the amount field. */
  currency: string;
  /** A save or a delete is on its way. */
  busy: boolean;
  onClose: () => void;
  writes: MonthWrites;
  opener?: ComponentProps<typeof Sheet>['opener'];
}

/**
 * The form that records a month, as a sheet that opens as tall as its content and can be dragged to the full height: the month, the
 * amount, and notes of up to 500 characters.
 *
 *  - Opened from a month's row it changes that month, and offers the way to delete it.
 *  - Opened with "Add a month" it starts on this month. Stepping onto a month that is recorded fills in its amount and notes and says
 *    that saving replaces them, exactly as the website's one form does ("posting against an existing month will update it"). The form
 *    follows the month: what was typed for one month is not carried to another.
 *  - The form knows the months of the pages of the list that were loaded. A month that is in none of them is called "Not recorded
 *    yet" only when those pages prove it (`knowMonths`). A month that may be on a page that was never opened gets no such caption and
 *    says that it may already have an amount and that saving replaces it, so nobody replaces a month, and tells every staff member
 *    about its amount, without a warning.
 *
 * Above Save it says who is told: everyone gets a notification when the amount changes. The phone never decides whether the amount
 * changed; the server does, and a save of the same amount with new notes simply says "Saved".
 *
 * Save and Delete need a connection (the module has no outbox): without one both are dimmed and say why. A 422 puts the server's
 * sentence under the input it is about (the amount or the notes: the month has no input).
 */
export function MonthFormSheet({ visible, month, startMonth, known, currency, busy, onClose, writes, opener }: MonthFormSheetProps) {
  const [chosen, setChosen] = useState(month ?? startMonth);
  const locked = month !== null;
  const existing = known.rows.find((row) => row.month === chosen) ?? null;
  const name = existing?.month_name ?? monthLabel(chosen);
  // A month that is in none of the loaded pages is new only when those pages prove that no page has it. One that may be on a page
  // that was never opened is not called new.
  const provenNew = existing === null && known.standing(chosen) === 'new';

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      // While a save or a delete is on its way the sheet stays: its answer closes it, or shows its error, here and not on a form
      // opened since (or on a closed one, where an error under an input would never be seen).
      dismissible={!busy}
      title={locked ? `Change ${name}` : 'Add a month'}
      subtitle={locked ? 'Update the amount or notes for the selected month.' : 'Add or update the monthly service charge for staff.'}
      opener={opener}
    >
      <MonthForm
        key={chosen}
        chosen={chosen}
        name={name}
        existing={existing}
        provenNew={provenNew}
        locked={locked}
        currency={currency}
        busy={busy}
        onStep={setChosen}
        onClose={onClose}
        writes={writes}
      />
    </Sheet>
  );
}

interface MonthFormProps {
  chosen: string;
  name: string;
  /** The month that is recorded for `chosen`, or null. */
  existing: ManagedMonth | null;
  /** No loaded page has the month, and the loaded pages prove that no page does. */
  provenNew: boolean;
  locked: boolean;
  currency: string;
  busy: boolean;
  onStep: (month: string) => void;
  onClose: () => void;
  writes: MonthWrites;
}

/** The small muted capitals above a field, as the kit's fields draw them. The control under it says the same words to a screen reader. */
function FieldLabel({ children }: { children: string }) {
  const { space } = useTheme();
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      role="caption"
      tone="muted"
      style={{ marginHorizontal: space.xs, marginBottom: space.sm, textTransform: 'uppercase', letterSpacing: 0.65 }}
    >
      {children}
    </Text>
  );
}

/** A muted sentence beside an information mark, read by a screen reader as one line. */
function Hint({ testID, children }: { testID: string; children: string }) {
  const { color, space } = useTheme();
  return (
    <View testID={testID} accessible accessibilityRole="text" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
      <Icon name="info" size={16} color={color.muted} style={{ marginTop: 1 }} />
      <Text role="caption" tone="muted" style={{ flex: 1 }}>
        {children}
      </Text>
    </View>
  );
}

/** Whether a write that failed still has to be said: it was sent, and the app is not already handling the failure elsewhere. */
function unsaid(outcome: WriteOutcome<unknown>): boolean {
  return !outcome.ok && !outcome.skipped && !isHandledElsewhere(outcome.error);
}

function MonthForm({ chosen, name, existing, provenNew, locked, currency, busy, onStep, onClose, writes }: MonthFormProps) {
  const { color, space } = useTheme();
  const online = useIsOnline();
  const deleteRef = useRef<View>(null);
  /** One submit at a time: a second press while the form is being checked sends nothing. */
  const checking = useRef(false);
  const form = useForm<MonthFormValues>({
    resolver: zodResolver(monthFormSchema),
    defaultValues: {
      month: chosen,
      amount: existing ? existing.amount.toFixed(2) : '',
      notes: existing?.notes ?? '',
    },
  });

  const submit = form.handleSubmit(async (values) => {
    const outcome = await writes.save(values);
    if (outcome.ok) {
      toast({ message: SAVED, tone: 'success' });
      onClose();
      return;
    }
    // Nothing was sent (no connection, or the same write was still on its way): the online guard already said why. A session that
    // ended, or a forced step, is the shell's to show.
    if (!unsaid(outcome)) return;
    // The server's sentence goes under the input it is about. Anything else is one toast.
    if (!applyFieldErrors(form, outcome.error, { only: FORM_FIELDS })) {
      toast({ message: errorSentence(outcome.error as ErrorLike), tone: 'danger' });
    }
  });

  const save = async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      await submit();
    } finally {
      checking.current = false;
    }
  };

  /** Asks first: deleting a month takes its amount away from every staff member and cannot be undone. */
  const askDelete = async () => {
    if (!existing) return;
    const yes = await confirm({
      title: `Delete ${name}?`,
      message: "Staff will no longer see this month's amount. This can't be undone.",
      confirmLabel: 'Delete',
      destructive: true,
      opener: deleteRef,
    });
    if (!yes) return;
    void haptic('warning');
    const outcome = await writes.remove(existing.id);
    if (outcome.ok) {
      toast({ message: `${name} deleted`, tone: 'success' });
      onClose();
    } else if (unsaid(outcome)) {
      toast({ message: errorSentence(outcome.error as ErrorLike), tone: 'danger' });
    }
  };

  const canWrite = online && !busy;

  return (
    <View testID="service-charge-month-sheet">
      <View testID="service-charge-month-form" style={{ gap: space.md }}>
        {locked ? null : (
          <>
            <View>
              <FieldLabel>Month</FieldLabel>
              {/* No caption for a month the loaded pages cannot place: saying "not recorded" would be a guess. */}
              <MonthStepper
                testID="service-charge-month-stepper"
                value={chosen}
                onChange={onStep}
                caption={existing ? 'Already recorded' : provenNew ? 'Not recorded yet' : undefined}
              />
            </View>
            {existing ? (
              <Hint testID="service-charge-existing-hint">{`${name} already has an amount. Saving replaces it.`}</Hint>
            ) : provenNew ? null : (
              <Hint testID="service-charge-may-be-recorded-hint">{`${name} may already have an amount. Saving replaces it.`}</Hint>
            )}
          </>
        )}

        <Controller
          control={form.control}
          name="amount"
          render={({ field, fieldState }) => (
            <Field
              ref={field.ref}
              testID="service-charge-amount-field"
              label="Amount"
              prefix={amountPrefix(currency)}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="done"
              autoCapitalize="none"
              autoCorrect={false}
              // "Done" puts the keyboard away so that Save can be reached. The return key is never blocked.
              onSubmitEditing={() => Keyboard.dismiss()}
            />
          )}
        />

        <Controller
          control={form.control}
          name="notes"
          render={({ field, fieldState }) => (
            <TextArea
              ref={field.ref}
              testID="service-charge-notes-field"
              label="Notes"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={fieldState.error?.message}
              hint={`Up to ${NOTES_MAX} characters.`}
              maxLength={NOTES_MAX}
              minHeight={88}
            />
          )}
        />

        {!online ? (
          <Text testID="service-charge-needs-connection" role="caption" tone="muted">
            Needs a connection
          </Text>
        ) : null}

        <View
          testID="service-charge-notify-line"
          accessible
          accessibilityRole="text"
          accessibilityLabel={NOTIFY_LINE}
          style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}
        >
          <Icon name="bell" size={18} color={color.muted} style={{ marginTop: 1 }} />
          <Text role="caption" tone="muted" style={{ flex: 1 }}>
            {NOTIFY_LINE}
          </Text>
        </View>

        <Button testID="service-charge-save" label="Save" loading={busy} loadingLabel="Saving..." disabled={!canWrite} block onPress={() => void save()} />

        {existing ? (
          <Card>
            <Row
              ref={deleteRef}
              testID="service-charge-delete"
              title="Delete this month"
              icon="x"
              iconTone="sand"
              destructive
              accessibilityLabel={`Delete ${name}`}
              disabled={!canWrite}
              onPress={() => void askDelete()}
            />
          </Card>
        ) : null}
      </View>
    </View>
  );
}
