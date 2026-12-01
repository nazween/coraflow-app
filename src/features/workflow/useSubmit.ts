import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';

import { applyFieldErrors, type ApplyFieldErrorsOptions } from './formErrors';

export interface UseSubmitOptions<T extends FieldValues> {
  /** The form whose inputs show the field messages of a 422. Without it every failure is a toast. */
  form?: Pick<UseFormReturn<T>, 'setError'>;
  /** Passed on to `applyFieldErrors` (`map`, `only`). */
  fieldOptions?: ApplyFieldErrorsOptions;
  /** Runs after the failure has been shown, with the error. */
  onError?: (error: unknown) => void;
}

export interface UseSubmitResult<A extends unknown[], R> {
  /** Runs the function. Answers its result, or `undefined` when it failed or was ignored because one was already running. */
  submit: (...args: A) => Promise<R | undefined>;
  /** True while the function runs. Give it to the primary button as `loading`. */
  busy: boolean;
  /** The error of the last run, or null. Cleared when the next run starts. */
  error: unknown;
}

/** Failures the app handles by itself somewhere else: a ended session, a forced step, a call that was cancelled. */
function handledElsewhere(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 401 || code === 'first_login' || code === 'new_pin' || code === 'aborted';
}

/**
 * Wraps a submit function with a busy state and the one way a form shows a failure:
 *  - a 422 with fields goes under the inputs (`applyFieldErrors`, when `form` is given);
 *  - anything else is one toast with the server's sentence (`errorSentence`), and an error haptic.
 * A second call while one is running is ignored, so a double tap sends once. The function may throw or reject; the hook
 * never does, so the caller can `await submit()` without a try block.
 *
 *     const form = useForm<Values>({ resolver: zodResolver(schema) });
 *     const { submit, busy } = useSubmit((values: Values) => api.post('/things', values), { form });
 *     <FormScreen submitting={busy} onSubmit={form.handleSubmit(submit)} ... />
 */
export function useSubmit<A extends unknown[], R, T extends FieldValues = FieldValues>(
  action: (...args: A) => Promise<R> | R,
  options: UseSubmitOptions<T> = {},
): UseSubmitResult<A, R> {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const latest = useRef({ action, options });
  useEffect(() => {
    latest.current = { action, options };
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = useCallback(async (...args: A): Promise<R | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      return await latest.current.action(...args);
    } catch (caught) {
      const { form, fieldOptions, onError } = latest.current.options;
      if (mounted.current) setError(caught);
      if (!handledElsewhere(caught)) {
        haptic('error');
        const placed = form ? applyFieldErrors(form, caught, fieldOptions) : false;
        if (!placed) toast({ message: errorSentence(caught as ErrorLike), tone: 'danger' });
      }
      onError?.(caught);
      return undefined;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  return { submit, busy, error };
}
