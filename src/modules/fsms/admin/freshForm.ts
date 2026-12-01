/**
 * Keeps a settings form on what the server holds now. A form starts from the settings that were loaded; when newer settings
 * arrive while it is open (a refresh, a notice, another admin's save, a pull to refresh), the form takes them as its new starting
 * point, and every field the person had changed keeps what they typed, still marked as changed against the newer values. So a
 * field nobody touched never holds an older value than the server's, and a Save never puts one back.
 */
import { useEffect, useRef } from 'react';
import type { FieldValues, Path, PathValue, UseFormReturn } from 'react-hook-form';

/** `values` is what the server holds now, as the form's fields take it. Keep it the same object while the settings are the same. */
export function useFreshForm<T extends FieldValues>(form: UseFormReturn<T>, values: T): void {
  const seen = useRef(values);
  const { reset, getValues, getFieldState, setValue } = form;
  useEffect(() => {
    // The first render: the form started from these very values.
    if (seen.current === values) return;
    seen.current = values;
    const typed = getValues();
    const changed = (Object.keys(typed) as Path<T>[]).filter((name) => getFieldState(name).isDirty);
    reset(values);
    for (const name of changed) {
      setValue(name, typed[name] as PathValue<T, Path<T>>, { shouldDirty: true, shouldValidate: true });
    }
  }, [values, reset, getValues, getFieldState, setValue]);
}
