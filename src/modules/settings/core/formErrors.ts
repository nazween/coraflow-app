import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

import { isApiError } from '@/lib/api';

/**
 * Puts messages under the inputs they belong to (react-hook-form's `setError`, type `server`), the first message of each
 * field, and focuses the first one. Answers true when at least one message was placed.
 *
 * `only` lists the inputs the form really has. A message for any other field is left out, so it is never lost under an input
 * that does not exist: when nothing is left the function answers false.
 */
export function placeFieldMessages<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError'>,
  fields: Record<string, string[]>,
  only: readonly string[],
): boolean {
  let placed = 0;
  for (const [name, messages] of Object.entries(fields)) {
    if (!only.includes(name)) continue;
    const message = messages.find((line) => typeof line === 'string' && line.trim() !== '');
    if (message === undefined) continue;
    form.setError(name as FieldPath<T>, { type: 'server', message: message.trim() }, { shouldFocus: placed === 0 });
    placed += 1;
  }
  return placed > 0;
}

/**
 * Puts the messages of a 422 under the inputs they belong to. Answers false when the error has no fields (a lost connection,
 * a 403, a 429): the caller then shows the error's own sentence as a toast.
 */
export function applyServerFields<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError'>,
  error: unknown,
  only: readonly string[],
): boolean {
  if (!isApiError(error)) return false;
  return placeFieldMessages(form, error.fields, only);
}
