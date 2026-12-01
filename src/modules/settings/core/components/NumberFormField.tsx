import React from 'react';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';

import type { NumberRule } from '../schemas';

import { NumberRow } from './NumberRow';

export interface NumberFieldDef {
  key: string;
  title: string;
  /** What the number is for; a function gets the text now typed (for "Now 5.0 MB"). */
  description?: string | ((value: string) => string);
  unit?: string;
  rule: NumberRule;
  variant?: 'field' | 'stepper';
}

export interface NumberFormFieldProps<T extends FieldValues> {
  control: Control<T>;
  def: NumberFieldDef;
  disabled?: boolean;
}

/** One whole-number field of a react-hook-form form: the row, wired to the form's value and its message (the rule's or the server's). */
export function NumberFormField<T extends FieldValues>({ control, def, disabled = false }: NumberFormFieldProps<T>) {
  return (
    <Controller
      control={control}
      name={def.key as Path<T>}
      render={({ field, fieldState }) => {
        const value = String(field.value ?? '');
        return (
          <NumberRow
            testID={`field-${def.key}`}
            title={def.title}
            description={typeof def.description === 'function' ? def.description(value) : def.description}
            unit={def.unit}
            rule={def.rule}
            variant={def.variant}
            value={value}
            onChange={field.onChange}
            error={fieldState.error?.message}
            disabled={disabled}
          />
        );
      }}
    />
  );
}

/** "5.0 MB" for a size in KB, or an empty text while the field holds something that is not a number. */
export function megabytes(kb: string): string {
  const value = Number(kb);
  return /^\d+$/.test(kb.trim()) && Number.isFinite(value) ? `${(value / 1024).toFixed(1)} MB` : '';
}
