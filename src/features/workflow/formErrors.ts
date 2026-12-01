import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

/** The part of an API error this file reads: a 422 puts its messages under `fields`. Any ApiError fits. */
export interface FieldErrorSource {
  fields?: Record<string, readonly string[] | string | undefined> | null;
}

export interface ApplyFieldErrorsOptions {
  /** Server field name to form field name, for the inputs the form names differently (`start_date` to `startDate`). */
  map?: Readonly<Record<string, string>>;
  /**
   * The names of the inputs the form really shows. A server message for any other field is skipped, so it is not lost
   * silently under an input that does not exist: when nothing is left, the function answers false and the caller shows
   * the message another way (`useSubmit` shows a toast).
   */
  only?: readonly string[];
}

function sourceOf(error: unknown): FieldErrorSource | null {
  return typeof error === 'object' && error !== null ? (error as FieldErrorSource) : null;
}

function firstMessage(value: readonly string[] | string | undefined): string | null {
  const text = typeof value === 'string' ? value : Array.isArray(value) ? value.find((line) => typeof line === 'string' && line.trim() !== '') : undefined;
  return typeof text === 'string' && text.trim() !== '' ? text.trim() : null;
}

/**
 * Puts the field messages of a 422 under the inputs they belong to (react-hook-form's `setError`, type `server`), the
 * first message of each field, and focuses the first input. Answers true when at least one message was placed, and false
 * when the error has no fields (a 403, a 409, a lost connection): the caller then shows the error's own sentence.
 *
 *     try { await save(values); } catch (error) { if (!applyFieldErrors(form, error)) toast({ message: errorSentence(error), tone: 'danger' }); }
 *
 * The server's names are snake_case and may be dotted (`items.0.name`); pass `map` when the form uses other names. The
 * `type` is `server`, so a field error clears the way react-hook-form clears any error: when the person edits the input.
 */
export function applyFieldErrors<T extends FieldValues>(
  form: Pick<UseFormReturn<T>, 'setError'>,
  error: unknown,
  options: ApplyFieldErrorsOptions = {},
): boolean {
  const fields = sourceOf(error)?.fields;
  if (!fields || typeof fields !== 'object') return false;

  let placed = 0;
  for (const [serverName, value] of Object.entries(fields)) {
    const message = firstMessage(value);
    if (message === null) continue;
    const name = options.map?.[serverName] ?? serverName;
    if (options.only && !options.only.includes(name)) continue;
    form.setError(name as FieldPath<T>, { type: 'server', message }, { shouldFocus: placed === 0 });
    placed += 1;
  }
  return placed > 0;
}
