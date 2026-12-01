import React from 'react';
import { View } from 'react-native';
import { Controller, useWatch, type Control, type UseFormClearErrors, type UseFormGetValues, type UseFormSetValue } from 'react-hook-form';

import { DateField } from '@/features/datetime';
import { Card, ChipGroup, Field, Group, Row, Section, Switch, Text, TextArea, useTheme } from '@/ui';

import { NOTES_MAX, TITLE_MAX, type TaskFormValues } from '../schemas';
import { PRIORITIES } from '../types';

export interface TaskFieldsProps {
  control: Control<TaskFormValues>;
  setValue: UseFormSetValue<TaskFormValues>;
  getValues: UseFormGetValues<TaskFormValues>;
  clearErrors: UseFormClearErrors<TaskFormValues>;
  /** The name shown on the "Assign to" row, or null while nobody is chosen. */
  assigneeName: string | null;
  /** The "Assign to" row was pressed: the screen opens the people picker. */
  onPickAssignee: () => void;
  /** "Heads of department only" is on: the people picker lists only them. */
  hodOnly: boolean;
  onHodOnlyChange: (value: boolean) => void;
  /** Greys the fields out while the form is being sent. */
  disabled?: boolean;
  /** The row's ref, so screen reader focus returns to it when the picker closes. */
  assigneeRef?: React.Ref<View>;
}

const PRIORITY_OPTIONS = PRIORITIES.map((priority) => ({ value: priority as string, label: priority }));

/** The six inputs of a task form. The new-task and edit screens share them, so the two ask the same things. */
export function TaskFields({
  control,
  setValue,
  getValues,
  clearErrors,
  assigneeName,
  onPickAssignee,
  hodOnly,
  onHodOnlyChange,
  disabled = false,
  assigneeRef,
}: TaskFieldsProps) {
  const { space } = useTheme();
  const start = useWatch({ control, name: 'start_date' });

  return (
    <>
      <Group>
        <Section title="Task">
          <Card padded>
            <Controller
              control={control}
              name="title"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <Field
                  testID="task-title-input"
                  label="Title"
                  value={value}
                  disabled={disabled}
                  maxLength={TITLE_MAX}
                  autoCapitalize="sentences"
                  returnKeyType="done"
                  error={fieldState.error?.message}
                  onBlur={onBlur}
                  onChange={onChange}
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Assign to">
          <Controller
            control={control}
            name="assign_to"
            render={({ fieldState }) => (
              <View style={{ gap: space.sm }}>
                <Card>
                  <Row
                    ref={assigneeRef}
                    testID="task-assign-row"
                    icon="people"
                    iconTone="sky"
                    title="Assign to"
                    value={assigneeName ?? 'Choose a person'}
                    disabled={disabled}
                    accessibilityHint="Choose who the task is for. It can be you."
                    onPress={onPickAssignee}
                  />
                  <Row
                    testID="task-hod-row"
                    title="Heads of department only"
                    subtitle="The list then shows only heads of department"
                    chevron={false}
                    trailing={<Switch testID="task-hod-switch" value={hodOnly} onChange={onHodOnlyChange} disabled={disabled} accessibilityLabel="Heads of department only" />}
                  />
                </Card>
                {fieldState.error ? (
                  <Text role="caption" tone="danger" accessibilityLiveRegion="polite" testID="task-assign-error">
                    {fieldState.error.message}
                  </Text>
                ) : null}
              </View>
            )}
          />
        </Section>
      </Group>

      <Group>
        <Section title="When">
          <Card padded>
            <Controller
              control={control}
              name="start_date"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <DateField
                  testID="task-start"
                  label="Starts on"
                  placeholder="Choose a date"
                  value={value}
                  disabled={disabled}
                  error={fieldState.error?.message}
                  onBlur={onBlur}
                  onChange={(next) => {
                    onChange(next);
                    // The due day is never before the start day: it moves with a start that has passed it.
                    const due = getValues('due_date');
                    if (next && due && due < next) {
                      setValue('due_date', next, { shouldDirty: true });
                      clearErrors('due_date');
                    }
                  }}
                />
              )}
            />
            <Controller
              control={control}
              name="due_date"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <DateField
                  testID="task-due"
                  label="Due on"
                  placeholder="Choose a date"
                  minDate={start || undefined}
                  value={value}
                  disabled={disabled}
                  error={fieldState.error?.message}
                  onBlur={onBlur}
                  onChange={onChange}
                />
              )}
            />
          </Card>
        </Section>
      </Group>

      <Group>
        <Section title="Priority">
          <Controller
            control={control}
            name="priority"
            render={({ field: { value, onChange }, fieldState }) => (
              <View style={{ gap: space.sm }}>
                <ChipGroup
                  testID="task-priority-chips"
                  accessibilityLabel="Priority"
                  options={PRIORITY_OPTIONS}
                  value={value || null}
                  disabled={disabled}
                  onChange={(next) => onChange(next)}
                />
                {fieldState.error ? (
                  <Text role="caption" tone="danger" accessibilityLiveRegion="polite">
                    {fieldState.error.message}
                  </Text>
                ) : null}
              </View>
            )}
          />
        </Section>
      </Group>

      <Group>
        <Section title="Notes">
          <Controller
            control={control}
            name="notes"
            render={({ field: { value, onChange, onBlur }, fieldState }) => (
              <TextArea
                testID="task-notes-input"
                accessibilityLabel="Notes"
                placeholder="Anything the person needs to know (optional)"
                value={value}
                disabled={disabled}
                maxLength={NOTES_MAX}
                minHeight={96}
                error={fieldState.error?.message}
                onBlur={onBlur}
                onChange={onChange}
              />
            )}
          />
        </Section>
      </Group>
    </>
  );
}
