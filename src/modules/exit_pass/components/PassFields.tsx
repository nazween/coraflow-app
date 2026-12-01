import React from 'react';
import { View } from 'react-native';
import { Controller, useWatch, type Control, type UseFormClearErrors, type UseFormGetValues, type UseFormSetValue } from 'react-hook-form';

import { DateField } from '@/features/datetime';
import { Card, ChipGroup, Field, Group, Section, Text, useTheme } from '@/ui';

import type { PassFormValues } from '../schemas';
import type { Choice } from '../types';

export interface PassFieldsProps {
  control: Control<PassFormValues>;
  setValue: UseFormSetValue<PassFormValues>;
  getValues: UseFormGetValues<PassFormValues>;
  clearErrors: UseFormClearErrors<PassFormValues>;
  leaveTypes: readonly Choice[];
  transferModes: readonly Choice[];
  /** The resort's day: no departure before it. */
  today: string;
  /** Greys the fields out while the form is being sent. */
  disabled?: boolean;
}

/** The five fields every exit pass form has. The form screen and the on-behalf screen share them, so the two ask the same things. */
export function PassFields({ control, setValue, getValues, clearErrors, leaveTypes, transferModes, today, disabled = false }: PassFieldsProps) {
  const { space } = useTheme();
  const departure = useWatch({ control, name: 'departure_date' });

  return (
    <>
      <Group>
        <Section title="When">
          <Card padded>
            <Controller
              control={control}
              name="departure_date"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <DateField
                  testID="exit-pass-departure"
                  label="Leaving on"
                  placeholder="Choose a date"
                  minDate={today}
                  today={today}
                  value={value}
                  disabled={disabled}
                  error={fieldState.error?.message}
                  onBlur={onBlur}
                  onChange={(next) => {
                    onChange(next);
                    // The way back starts on the day you leave, and is never before it.
                    const back = getValues('return_date');
                    if (next && (!back || back < next)) {
                      setValue('return_date', next, { shouldDirty: true });
                      clearErrors('return_date');
                    }
                  }}
                />
              )}
            />
            <Controller
              control={control}
              name="return_date"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <DateField
                  testID="exit-pass-return"
                  label="Coming back on"
                  placeholder="Choose a date"
                  minDate={departure || today}
                  today={today}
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
        <Section title="Where to">
          <Card padded>
            <Controller
              control={control}
              name="destination"
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <Field
                  testID="exit-pass-destination"
                  label="Going to"
                  value={value}
                  disabled={disabled}
                  autoCapitalize="words"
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
        <Section title="Travelling by">
          <Controller
            control={control}
            name="transfer_mode"
            render={({ field: { value, onChange }, fieldState }) => (
              <View style={{ gap: space.sm }}>
                <ChipGroup
                  testID="exit-pass-transfer"
                  accessibilityLabel="Travelling by"
                  options={transferModes}
                  value={value || null}
                  disabled={disabled}
                  onChange={onChange}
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
        <Section title="Type of leave">
          <Controller
            control={control}
            name="leave_type"
            render={({ field: { value, onChange }, fieldState }) => (
              <View style={{ gap: space.sm }}>
                <ChipGroup
                  testID="exit-pass-leave-type"
                  accessibilityLabel="Type of leave"
                  options={leaveTypes}
                  value={value || null}
                  disabled={disabled}
                  onChange={onChange}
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
    </>
  );
}

/** The names of the five inputs: a 422's messages for any other field would have no place under an input. */
export const FIELD_NAMES = ['departure_date', 'return_date', 'destination', 'transfer_mode', 'leave_type'] as const;
