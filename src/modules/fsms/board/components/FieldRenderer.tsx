import React from 'react';
import { Platform, View } from 'react-native';

import { DateField, TimeField } from '@/features/opskit';
import { Card, CheckRow, Field, Icon, Row, Text, useTheme } from '@/ui';

import type { ChecklistItem, FieldDef, StaffMember } from '../../schemas';
import { numberInput, type FormValue } from '../entryForm';
import { Checklist, ROW_HEIGHT } from './Checklist';

/** The number pad: the symbol pad of iOS and the signed pad of Android both have a minus sign, which a freezer's -18 needs. */
const NUMBER_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric';

export interface ChoiceOption {
  value: string;
  label: string;
}

export interface ChoiceListProps {
  label: string;
  options: readonly ChoiceOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** What to say when there is nothing to choose from. */
  empty?: string;
  /** A second tap on the chosen row clears the choice: for a field that may be left empty. */
  clearable?: boolean;
  hint?: string;
  testID?: string;
}

/**
 * One of a few choices as 56 pt rows with a check mark on the chosen one (a select, or a team member). The words can be long
 * ("Ground meat or seafood, eggs for hot holding (68°C)"), so they are rows that wrap, not chips.
 */
export function ChoiceList({ label, options, value, onChange, disabled = false, empty, clearable = false, hint, testID = 'fsms-choice' }: ChoiceListProps) {
  const { space, color } = useTheme();
  return (
    <View testID={testID} accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space.sm }}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      {options.length === 0 ? (
        <Text role="subhead" tone="muted" testID={`${testID}-empty`}>
          {empty ?? 'Nothing to choose from.'}
        </Text>
      ) : (
        <Card>
          {options.map((option) => {
            const chosen = option.value === value;
            return (
              <Row
                key={option.value}
                testID={`${testID}-${option.value}`}
                title={option.label}
                chevron={false}
                disabled={disabled}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen, disabled }}
                accessibilityHint={chosen && clearable ? 'Tap again to clear' : undefined}
                trailing={chosen ? <Icon name="check" size={22} color={color.tealInk} strokeWidth="strong" /> : undefined}
                onPress={() => onChange(chosen && clearable ? '' : option.value)}
                style={{ minHeight: ROW_HEIGHT }}
              />
            );
          })}
        </Card>
      )}
      {hint ? (
        <Text role="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export interface FieldRendererProps {
  field: FieldDef;
  value: FormValue | undefined;
  onChange: (value: FormValue) => void;
  /** The team members of the outlet (`board.staff`), for a field of kind `staff`. */
  staff: readonly StaffMember[];
  /** The cleaning areas of the outlet (`board.checklist`), for a field of kind `checklist`. */
  checklist: readonly ChecklistItem[];
  disabled?: boolean;
  /** A sentence about what is wrong with the value, shown under the field. */
  error?: string | null;
  testID?: string;
}

/** The label of a field with its unit: "Actual (INT), °C". */
export function labelOf(field: FieldDef): string {
  const unit = field.unit?.trim();
  return unit ? `${field.label}, ${unit}` : field.label;
}

/** The line under a field: the form's own help, or whether it may be left empty, or that it can wait. */
export function hintOf(field: FieldDef): string | undefined {
  if (field.help) return field.help;
  if (field.fill === 'later') return 'Can be filled in later';
  return field.required ? undefined : 'Optional';
}

/**
 * One field of a form, drawn from its definition by kind (the web's `fieldHTML`, as one component per kind, driven by the server's
 * definition and not hard-coded per form):
 *
 *   number     a number pad with its unit in the label; digits, one decimal point or comma, and a minus sign
 *   time       the time wheel (a minute at a time, with Now); empty allowed when the field is not required
 *   date       the date picker; empty allowed when the field is not required
 *   select     rows with a check on the chosen one (the options are the server's value to label map)
 *   staff      rows of the outlet's team members
 *   bool       a 56 pt tick row
 *   checklist  a tick row per cleaning area of the outlet
 *   text       one line, up to 300 characters
 *
 * A kind the app does not know is drawn as a text field, so a form the server adds later can still be filled in.
 */
export function FieldRenderer({ field, value, onChange, staff, checklist, disabled = false, error, testID }: FieldRendererProps) {
  const id = testID ?? `fsms-field-${field.name}`;
  const { space } = useTheme();
  const text = typeof value === 'string' ? value : '';
  const hint = hintOf(field);

  switch (field.type) {
    case 'number':
      return (
        <Field
          testID={id}
          label={labelOf(field)}
          value={text}
          onChange={(next) => onChange(numberInput(next))}
          keyboardType={NUMBER_KEYBOARD}
          maxLength={8}
          autoCorrect={false}
          autoComplete="off"
          disabled={disabled}
          hint={hint}
          error={error ?? undefined}
        />
      );
    case 'time':
      return (
        <TimeField
          testID={id}
          label={field.label}
          value={text}
          onChange={onChange}
          minuteStep={1}
          clearable={!field.required}
          disabled={disabled}
          hint={hint}
          error={error ?? undefined}
        />
      );
    case 'date':
      return (
        <DateField
          testID={id}
          label={field.label}
          value={text}
          onChange={onChange}
          clearable={!field.required}
          disabled={disabled}
          hint={hint}
          error={error ?? undefined}
        />
      );
    case 'select':
      return (
        <ChoiceList
          testID={id}
          label={field.required ? field.label : `${field.label} (optional)`}
          options={Object.entries(field.options ?? {}).map(([optionValue, label]) => ({ value: optionValue, label }))}
          value={text}
          onChange={onChange}
          disabled={disabled}
          clearable={!field.required}
          hint={field.help}
        />
      );
    case 'staff':
      return (
        <ChoiceList
          testID={id}
          label={field.required ? field.label : `${field.label} (optional)`}
          options={staff.map((member) => ({ value: String(member.id), label: member.name }))}
          value={text}
          onChange={onChange}
          disabled={disabled}
          clearable={!field.required}
          empty="No team members are set up for this outlet. An FSMS admin adds them in Settings."
          hint={field.help}
        />
      );
    case 'bool':
      return (
        <Card testID={id}>
          <CheckRow
            testID={`${id}-tick`}
            label={field.label}
            value={value === true}
            disabled={disabled}
            onChange={onChange}
            style={{ minHeight: ROW_HEIGHT, paddingHorizontal: space.lg }}
          />
        </Card>
      );
    case 'checklist': {
      const ticked = Array.isArray(value) ? value : [];
      return (
        <View testID={id} style={{ gap: space.sm }}>
          <Text role="caption" tone="muted">
            {field.label}
          </Text>
          <Checklist
            testID={`${id}-list`}
            items={checklist}
            selected={ticked}
            disabled={disabled}
            // The ticks keep the order they were made in: the server compares a saved line with the order it was saved in.
            onToggle={(areaId, on) => onChange(on ? (ticked.includes(areaId) ? ticked : [...ticked, areaId]) : ticked.filter((item) => item !== areaId))}
          />
        </View>
      );
    }
    default:
      return (
        <Field
          testID={id}
          label={field.label}
          value={text}
          onChange={onChange}
          maxLength={300}
          autoComplete="off"
          disabled={disabled}
          hint={hint}
          error={error ?? undefined}
        />
      );
  }
}
