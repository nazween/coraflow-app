/**
 * Limits (parity row FSMS-15): the numbers every reading is checked against, by group, with what the FSMS record forms say
 * under each. A minimum and a maximum share a row with two numeric fields; every other limit is a field of its own. One save sends
 * every group and every key, the ones not changed here as the server has them now: the server keeps only what it is sent. The
 * server is the only judge of a reading; the app never copies a limit.
 */
import React, { useMemo } from 'react';
import { Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';

import { Card, Field, Group, Section, Text, useTheme } from '@/ui';

import { SettingsPageFrame, SettingsForbidden } from '../components/AdminFrame';
import { useFreshForm } from '../freshForm';
import { SaveBar } from '../components/SaveBar';
import { limitGroups, type LimitRow } from '../format';
import { useSendSave, useSettingsPage } from '../hooks';
import { limitsPayload, limitValue } from '../payloads';
import { limitsFormSchema, type FsmsSettings, type LimitField, type Limits, type LimitsFormValues } from '../schemas';

const TEST_ID = 'fsms-limits';

/** The number pad with the minus a freezer's -18 needs: the symbol pad on iOS, the signed pad on Android. */
const NUMBER_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric';

const FIELD_WIDTH = 112;

/** One limit as the person types it. `label` is empty for a limit that is alone on its row: the row's title names it. */
function LimitFieldInput({
  field,
  row,
  control,
  style,
}: {
  field: LimitField;
  row: LimitRow;
  control: ReturnType<typeof useForm<LimitsFormValues>>['control'];
  style: StyleProp<ViewStyle>;
}) {
  return (
    <Controller
      control={control}
      name={field.field}
      render={({ field: input, fieldState }) => (
        <Field
          testID={`${TEST_ID}-${field.field}`}
          label={field.label === '' ? undefined : field.label}
          accessibilityLabel={field.label === '' ? `${row.title}${row.unit ? `, ${row.unit}` : ''}` : `${row.title}, ${field.label}`}
          value={input.value}
          onChange={input.onChange}
          onBlur={input.onBlur}
          error={fieldState.error?.message}
          keyboardType={NUMBER_KEYBOARD}
          autoCorrect={false}
          autoCapitalize="none"
          style={style}
        />
      )}
    />
  );
}

/**
 * A row of the limits table: what the limit is, the default under it, and one field or two. A limit alone keeps its field at the
 * right of its title. A minimum and a maximum would leave the title too little room beside two fields on a phone, so their title
 * and default go on a line of their own and the two fields share the width under it.
 */
function LimitTableRow({ row, control }: { row: LimitRow; control: ReturnType<typeof useForm<LimitsFormValues>>['control'] }) {
  const { space } = useTheme();
  const defaults = row.fields.map((field) => String(field.defaultValue)).join(' to ');
  const pair = row.fields.length > 1;
  const title = (
    <View style={{ flex: pair ? undefined : 1, gap: space.xs, paddingTop: pair ? 0 : space.sm }}>
      <Text role="body" style={{ flexShrink: 1 }}>
        {row.title}
        {row.unit ? ` (${row.unit})` : ''}
      </Text>
      <Text role="caption" tone="muted">
        Default {defaults}
      </Text>
    </View>
  );
  const fields = row.fields.map((field) => (
    <LimitFieldInput key={field.field} field={field} row={row} control={control} style={pair ? { flex: 1, minWidth: 0 } : { width: FIELD_WIDTH }} />
  ));

  if (pair) {
    return (
      <View style={{ gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        {title}
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>{fields}</View>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, minHeight: 56 }}>
      {title}
      {fields}
    </View>
  );
}

/** The value of every field as the settings hold it now. */
const fieldValues = (fields: readonly LimitField[]): LimitsFormValues => Object.fromEntries(fields.map((field) => [field.field, String(field.value)]));

function LimitsForm({ settings }: { settings: FsmsSettings }) {
  const { send, sending, error } = useSendSave();
  const groups = useMemo(() => limitGroups(settings.limits, settings.limit_defaults), [settings]);
  const fields = useMemo(() => groups.flatMap((group) => group.rows.flatMap((row) => row.fields)), [groups]);
  const schema = useMemo(() => limitsFormSchema(fields), [fields]);
  const loaded = useMemo(() => fieldValues(fields), [fields]);
  const form = useForm<LimitsFormValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: loaded,
  });
  const { control, handleSubmit, formState, reset } = form;
  // Read here so the form keeps track of which fields were changed: the save sends only those as typed.
  const { dirtyFields } = formState;
  // Newer settings: every field not changed here takes the server's value now; a changed one keeps what was typed.
  useFreshForm(form, loaded);

  const submit = handleSubmit(async (values) => {
    // Every group and every key goes back: a field the person changed with what it holds now, every other one as the server
    // has it now (not as it was when the page opened), so a newer value saved meanwhile is not put back to an older one.
    const changed = dirtyFields as Partial<Record<string, boolean>>;
    const limits: Limits = {};
    for (const group of groups) {
      limits[group.group] = {};
      for (const field of group.rows.flatMap((row) => row.fields)) {
        const typed = values[field.field];
        limits[group.group][field.key] = changed[field.field] && typed !== undefined ? limitValue(typed) : field.value;
      }
    }
    if (await send(limitsPayload(limits))) reset(values);
  });

  return (
    <>
      {groups.map((group) => (
        <Group key={group.group}>
          <Section variant="small" title={group.title}>
            <Card testID={`${TEST_ID}-group-${group.group}`}>
              {group.rows.map((row) => (
                <LimitTableRow key={row.key} row={row} control={control} />
              ))}
            </Card>
          </Section>
        </Group>
      ))}
      <Group>
        <Text role="caption" tone="muted">
          The numbers come from the FSMS record forms. Change them only when the FSMS manual changes.
        </Text>
      </Group>
      <Group>
        <SaveBar
          label="Save limits"
          onPress={() => void submit()}
          busy={sending}
          invalid={!formState.isValid}
          nothingToSave={!formState.isDirty}
          error={error}
          testID={`${TEST_ID}-save`}
        />
      </Group>
    </>
  );
}

export function LimitsScreen() {
  const page = useSettingsPage();

  if (!page.admin) return <SettingsForbidden title="Limits" testID={TEST_ID} />;

  return (
    <SettingsPageFrame
      title="Limits"
      testID={TEST_ID}
      forbidden={page.forbidden}
      query={page.query}
      lead="The numbers every reading is checked against, with the default of each under it. They can be from -60 to 1000."
    >
      {(settings) => <LimitsForm settings={settings} />}
    </SettingsPageFrame>
  );
}
