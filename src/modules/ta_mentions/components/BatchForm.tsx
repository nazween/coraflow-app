import React, { useMemo, useRef, useState, type ReactNode } from 'react';
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';

import { MonthStepper, StaffPicker, type Person, type StaffSearch } from '@/features/opskit';
import { Banner, Button, Card, Field, Icon, Row, Text, toast, useTheme } from '@/ui';

import { fieldMessage, type Refusal } from '../refusal';
import {
  LABEL_MAX,
  MAX_ROWS,
  addEntry,
  batchFormSchema,
  peopleMentions,
  positionsInBody,
  sortEntries,
  totalsOf,
  type BatchFormOutput,
  type BatchFormValues,
  type MentionRowValues,
} from '../schemas';
import { MENTION_ROW_INSET, MentionRow } from './MentionRow';

export interface BatchFormProps {
  /** The values the form starts from: a new batch, or a batch that is being edited. */
  initial: BatchFormValues;
  /** Finds people for the picker. */
  search: StaffSearch;
  /** Without a connection nothing can be saved: a new batch posts to the staff feed, so there is no outbox for it. */
  online: boolean;
  /** A save is on its way. */
  busy: boolean;
  /** What the server said about the last save, or nothing yet. */
  refusal: Refusal | null;
  /** The sentence above Save that says what saving does. */
  note: ReactNode;
  submitLabel: string;
  /** What a screen reader says for Save, with what it does: "Save & post to feed". */
  submitSpoken: string;
  /** The heading of the list. */
  peopleTitle: string;
  offlineTitle: string;
  offlineMessage: string;
  /** The form changed after its last save. */
  onChange: () => void;
  /** The form passed its own rules. */
  onSubmit: (values: BatchFormOutput) => void;
  /** The start of every test id of the form, for example `ta-log`. */
  prefix?: string;
}

/** The website's own example for the label, in the form the resort writes its periods. */
const LABEL_PLACEHOLDER = 'e.g. Nov 21 - Dec 20, 2026';
/** The room under a section heading, as the UI kit's Section leaves it. */
const HEADING_BOTTOM = 10;

type FormValues = BatchFormOutput;
type FormRow = FormValues['entries'][number];

/** One row as it is shown: the form's values, the form's index of the row, and the key the list library gave it. */
interface ShownRow extends FormRow {
  index: number;
  key: string;
}

/** An empty list that stays the same list, so a form without rows does not look changed on every render. */
const NO_ROWS: FormRow[] = [];

/**
 * The rows in the order they are shown: highest count first. Rows with the same count keep the order of `order` (the keys
 * of the rows as they were shown before; the ones no longer on the list are skipped), and a row that is not in `order`
 * yet comes after the ones it ties with.
 */
function rank(entries: readonly FormRow[], fields: readonly { rowKey: string }[], order: readonly string[]): ShownRow[] {
  const keyed = new Map<string, ShownRow>();
  entries.forEach((row, index) => {
    const key = fields[index]?.rowKey ?? String(index);
    keyed.set(key, { ...row, index, key });
  });
  const before = order.filter((key) => keyed.has(key)).map((key) => keyed.get(key) as ShownRow);
  const added = [...keyed.values()].filter((row) => !order.includes(row.key));
  return sortEntries([...before, ...added]);
}

/** The sentence about the list as a whole, when there is one ("Add at least one person."). */
function listMessage(list: FieldErrors<MentionRowValues> | undefined): string | null {
  const own = list as (FieldErrors<MentionRowValues> & { message?: string }) | undefined;
  return own?.root?.message ?? own?.message ?? null;
}

/**
 * The form of a new batch and of an edit: the month, an optional period label, and the rows of people with their counts.
 *
 * react-hook-form holds the values and zod checks them (`batchFormSchema`): the rules are the website's own, so a mistake
 * is found before anything is sent. The rows are kept in the order they were added and shown highest count first. The
 * body goes by count too, but rows with the same count in the order they were added, which is not always the order on
 * screen: so a message the server puts on `entries.2.mention_count` lands under the row that is third in the body
 * (`positionsInBody`), not simply under the third row on screen. A person is never on the list twice: the picker leaves out
 * the people who are on it, and the form itself keeps the rule too (by id).
 *
 * The screen that uses the form does the saving: it gets the values that passed the rules, and gives back whether the
 * phone is online, whether a save is on its way, and what the server said about the last one.
 */
export function BatchForm({
  initial,
  search,
  online,
  busy,
  refusal,
  note,
  submitLabel,
  submitSpoken,
  peopleTitle,
  offlineTitle,
  offlineMessage,
  onChange,
  onSubmit,
  prefix = 'ta-log',
}: BatchFormProps) {
  const { space } = useTheme();
  const form = useForm<FormValues>({ resolver: zodResolver(batchFormSchema), defaultValues: initial, mode: 'onTouched' });
  const list = useFieldArray({ control: form.control, name: 'entries', keyName: 'rowKey' });
  const month = useWatch({ control: form.control, name: 'month' });
  const entries = useWatch({ control: form.control, name: 'entries' }) ?? NO_ROWS;
  const { errors } = form.formState;

  const [picking, setPicking] = React.useState(false);
  const addButton = useRef<View>(null);

  // The messages under the inputs follow the form until it is changed; after a save was refused they are checked again
  // as the person puts things right.
  const changed = () => {
    onChange();
    if (form.formState.isSubmitted) void form.trigger();
  };

  // The rows as they are shown, highest count first. Rows with the same count keep the order they had on screen (a row
  // that climbs up to a tie stays under the one it reached), and a row that is new comes after the ones it ties with.
  // The order of the last render is kept as state, the way React keeps information from previous renders: when the rows
  // change, the new order is worked out from the old one and kept before this render is used.
  const [seen, setSeen] = useState(entries);
  const [order, setOrder] = useState<readonly string[]>([]);
  if (seen !== entries) {
    setSeen(entries);
    setOrder(rank(entries, list.fields, order).map((row) => row.key));
  }
  const shown = useMemo<ShownRow[]>(() => rank(entries, list.fields, order), [entries, list.fields, order]);
  // Where the server puts each row, in the order the body sends them (`batchBody`). It is not always the order on screen.
  const positions = useMemo(() => positionsInBody(entries), [entries]);

  const setCount = (index: number, count: number) => {
    form.setValue(`entries.${index}.count`, count, { shouldDirty: true });
    changed();
  };

  const remove = (index: number) => {
    list.remove(index);
    changed();
  };

  const pick = (person: Person) => {
    if (person.id === null) return;
    const now = form.getValues('entries');
    const next = addEntry(now, {
      id: person.id,
      staff_id: person.staff_id,
      name: person.name,
      department: person.department ?? null,
      position: person.position ?? null,
    });
    if (next === now) {
      toast({ message: `${person.name} is already on the list.`, tone: 'info' });
      return;
    }
    list.append(next[next.length - 1], { shouldFocus: false });
    changed();
  };

  const monthWrong = errors.month?.message ?? fieldMessage(refusal, 'month') ?? null;
  const listed = entries.map((row) => row.staff_id).filter((staffId) => staffId !== '');
  const full = entries.length >= MAX_ROWS;
  const { people, mentions } = totalsOf(entries);
  const aboutTheList = listMessage(errors.entries);

  return (
    <View testID={`${prefix}-form`} style={{ gap: space.xxl }}>
      <View style={{ gap: space.sm, marginHorizontal: space.gutter }}>
        {!online ? <Banner tone="warn" icon="cloud-off" title={offlineTitle} message={offlineMessage} testID={`${prefix}-offline`} /> : null}
        {refusal?.message ? <Banner tone={refusal.tone} title={refusal.message} testID={`${prefix}-refused`} /> : null}
      </View>

      <View style={{ marginHorizontal: space.gutter }}>
        <Card padded>
          <View style={{ gap: space.md }}>
            <MonthStepper
              testID={`${prefix}-month`}
              value={month}
              onChange={(next) => {
                form.setValue('month', next, { shouldDirty: true });
                changed();
              }}
            />
            {monthWrong ? <ErrorLine text={monthWrong} testID={`${prefix}-month-error`} /> : null}
            <Controller
              control={form.control}
              name="period_label"
              render={({ field, fieldState }) => (
                <Field
                  testID={`${prefix}-label`}
                  label="Period label (optional)"
                  placeholder={LABEL_PLACEHOLDER}
                  maxLength={LABEL_MAX}
                  value={field.value}
                  onBlur={field.onBlur}
                  onChange={(text) => {
                    field.onChange(text);
                    changed();
                  }}
                  error={fieldState.error?.message ?? fieldMessage(refusal, 'period_label') ?? undefined}
                  returnKeyType="done"
                />
              )}
            />
          </View>
        </Card>
      </View>

      <View style={{ marginHorizontal: space.gutter }}>
        <View style={[styles.heading, { columnGap: space.sm, marginHorizontal: space.xs, marginBottom: HEADING_BOTTOM }]}>
          <Text role="section" tone="lagoon" accessibilityRole="header" style={styles.headingTitle}>
            {peopleTitle}
          </Text>
          <View testID={`${prefix}-totals`}>
            <Text role="caption" tone="muted">
              {peopleMentions(people, mentions)}
            </Text>
          </View>
        </View>
        <Card>
          {shown.map((row) => {
            // The server numbers the rows as they are sent.
            const at = positions[row.index];
            const own = errors.entries?.[row.index];
            return (
              <MentionRow
                key={row.key}
                row={row}
                prefix={prefix}
                separatorInset={MENTION_ROW_INSET}
                error={own?.id?.message ?? fieldMessage(refusal, `entries.${at}.employee_id`) ?? null}
                countError={own?.count?.message ?? fieldMessage(refusal, `entries.${at}.mention_count`) ?? null}
                disabled={busy}
                onCountChange={(count) => setCount(row.index, count)}
                onRemove={() => remove(row.index)}
              />
            );
          })}
          <View ref={addButton} collapsable={false}>
            <Row
              testID={`${prefix}-add`}
              icon="plus"
              iconTone="sand"
              title="Add person"
              subtitle={full ? `A batch can list at most ${MAX_ROWS} people.` : undefined}
              onPress={() => setPicking(true)}
              disabled={!online || busy || full}
              chevron={false}
            />
          </View>
        </Card>
        {aboutTheList ? <ErrorLine text={aboutTheList} style={{ marginHorizontal: space.lg, marginTop: space.sm }} /> : null}
      </View>

      <View style={{ marginHorizontal: space.gutter, gap: space.sm }}>
        {note}
        <Button
          testID={`${prefix}-save`}
          label={submitLabel}
          accessibilityLabel={submitSpoken}
          block
          loading={busy}
          disabled={!online}
          onPress={() => void form.handleSubmit((values) => onSubmit(values))()}
        />
      </View>

      <StaffPicker
        visible={picking}
        onClose={() => setPicking(false)}
        onPick={pick}
        search={search}
        excludeStaffIds={listed}
        title="Add a person"
        subtitle="People already on the list are not shown."
        placeholder="Search by name, staff ID or department"
        opener={addButton}
        testID={`${prefix}-picker`}
      />
    </View>
  );
}

/** A message under an input or a list: an alert icon and the words, in red, read as one line. */
function ErrorLine({ text, testID, style }: { text: string; testID?: string; style?: ViewStyle }) {
  const { color, space } = useTheme();
  return (
    <View accessible accessibilityLiveRegion="polite" testID={testID} style={[styles.error, { columnGap: space.xs }, style]}>
      <Icon name="alert" size={16} color={color.danger} />
      <Text role="caption" tone="danger" style={styles.errorText}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  headingTitle: { flexShrink: 1 },
  error: { flexDirection: 'row', alignItems: 'flex-start' },
  errorText: { flex: 1, minWidth: 0 },
});
