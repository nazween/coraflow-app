import React from 'react';
import { Pressable, Text } from 'react-native';
import { act, fireEvent, renderHook, screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';

import { ApiError } from '@/lib/api';
import { renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import { applyFieldErrors } from '../formErrors';
import { useSubmit } from '../useSubmit';

type Values = { purpose: string; destination: string };

function formWithSpy() {
  const setError = jest.fn();
  return { form: { setError }, setError };
}

describe('applyFieldErrors', () => {
  it('puts the first message of each 422 field under its input, as a server error, and says it did', () => {
    const { form, setError } = formWithSpy();
    const error = new ApiError({
      status: 422,
      code: 'validation_failed',
      message: 'Check the form.',
      fields: { purpose: ['Say why.', 'Too short.'], destination: ['Pick a place.'] },
    });

    expect(applyFieldErrors(form, error)).toBe(true);

    expect(setError).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenNthCalledWith(1, 'purpose', { type: 'server', message: 'Say why.' }, { shouldFocus: true });
    expect(setError).toHaveBeenNthCalledWith(2, 'destination', { type: 'server', message: 'Pick a place.' }, { shouldFocus: false });
  });

  it('answers false, and touches nothing, when the error has no fields', () => {
    const { form, setError } = formWithSpy();
    expect(applyFieldErrors(form, new ApiError({ status: 403, code: 'forbidden', message: 'No.' }))).toBe(false);
    expect(applyFieldErrors(form, new Error('Network request failed'))).toBe(false);
    expect(applyFieldErrors(form, null)).toBe(false);
    expect(applyFieldErrors(form, { fields: {} })).toBe(false);
    expect(applyFieldErrors(form, { fields: { purpose: [] } })).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });

  it('maps server names to form names, and skips fields the form does not show', () => {
    const { form, setError } = formWithSpy();
    const error = { fields: { start_date: ['Pick a day.'], secret_flag: ['Nope.'] } };

    expect(applyFieldErrors(form, error, { map: { start_date: 'startDate' }, only: ['startDate'] })).toBe(true);
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith('startDate', { type: 'server', message: 'Pick a day.' }, { shouldFocus: true });

    setError.mockClear();
    // Only a field the form does not show: nothing is placed, so the caller must say the message another way.
    expect(applyFieldErrors(form, { fields: { secret_flag: ['Nope.'] } }, { only: ['startDate'] })).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });

  it('works with a real react-hook-form: the message lands in formState.errors', async () => {
    const { result } = await renderHook(() => {
      const form = useForm<Values>({ defaultValues: { purpose: '', destination: '' } });
      // Reading the errors while rendering is what subscribes the component to them, as a screen does.
      return { form, errors: form.formState.errors };
    });
    let placed = false;
    await act(async () => {
      placed = applyFieldErrors(result.current.form, { fields: { purpose: ['Say why.'] } });
    });
    expect(placed).toBe(true);
    expect(result.current.errors.purpose?.message).toBe('Say why.');
    expect(result.current.errors.purpose?.type).toBe('server');
  });
});

describe('useSubmit', () => {
  afterEach(async () => {
    await act(async () => {
      resetAllOverlays();
    });
  });

  /** A tiny screen: one button that submits, the busy flag and the last error as text. */
  function Probe({ action, form }: { action: () => Promise<unknown>; form?: { setError: jest.Mock } }) {
    const { submit, busy } = useSubmit(action, { form });
    return (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel="Send" onPress={() => void submit()} />
        <Text testID="state">{busy ? 'busy' : 'idle'}</Text>
      </>
    );
  }
  const press = async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  };

  it('is busy while the function runs, runs it once for a double tap, and answers its result', async () => {
    let finish!: (value: string) => void;
    const action = jest.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    await renderWithHosts(<Probe action={action} />);

    await press();
    await press();
    expect(screen.getByTestId('state').props.children).toBe('busy');
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => finish('done'));
    expect(screen.getByTestId('state').props.children).toBe('idle');

    await press();
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('shows a toast with the server sentence for an error that has no fields, and never rejects', async () => {
    const action = jest.fn(async () => {
      throw new ApiError({ status: 409, code: 'conflict', message: 'That pass was already approved.' });
    });
    await renderWithHosts(<Probe action={action} />);

    await press();

    expect(await screen.findByText('That pass was already approved.')).toBeTruthy();
    expect(screen.getByTestId('state').props.children).toBe('idle');
  });

  it('puts 422 fields under the inputs instead of a toast when a form is given', async () => {
    const { form, setError } = formWithSpy();
    const action = jest.fn(async () => {
      throw new ApiError({ status: 422, code: 'validation_failed', message: 'Check the form.', fields: { purpose: ['Say why.'] } });
    });
    await renderWithHosts(<Probe action={action} form={form as never} />);

    await press();

    expect(setError).toHaveBeenCalledWith('purpose', { type: 'server', message: 'Say why.' }, { shouldFocus: true });
    expect(screen.queryByText('Check the form.')).toBeNull();
  });

  it('shows a toast when the 422 names only fields the form does not have', async () => {
    const { form } = formWithSpy();
    const action = jest.fn(async () => {
      throw new ApiError({ status: 422, code: 'validation_failed', message: 'Pick a later date.', fields: {} });
    });
    await renderWithHosts(<Probe action={action} form={form as never} />);

    await press();

    expect(await screen.findByText('Pick a later date.')).toBeTruthy();
  });

  it('stays quiet for a failure the app handles elsewhere (an ended session)', async () => {
    const action = jest.fn(async () => {
      throw new ApiError({ status: 401, code: 'unauthenticated', message: 'Sign in.' });
    });
    await renderWithHosts(<Probe action={action} />);

    await press();

    expect(screen.queryByText('Your session has ended. Sign in again.')).toBeNull();
    expect(screen.queryByText('Sign in.')).toBeNull();
  });
});
