import React, { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Controller, useForm, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

import { Button } from '@/ui';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import { DateField } from '../DateField';
import { DateTimeField } from '../DateTimeField';
import { TimeField } from '../TimeField';
import { WHEEL_ITEM } from '../TimeWheel';

// A test renderer has no native views, so findNodeHandle finds nothing: give any view a handle, as the Sheet tests do.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

interface Values {
  startDate: string;
  pickup: string;
  leavesAt: string;
}

const schema = z.object({
  startDate: z.string().min(1, 'Choose a start date'),
  pickup: z.string().min(1, 'Choose a pick-up time'),
  leavesAt: z.string().min(1, 'Choose when you leave'),
});

function Fields({ control }: { control: Control<Values> }) {
  return (
    <>
      <Controller
        control={control}
        name="startDate"
        render={({ field, fieldState }) => <DateField {...field} label="Start date" today="2026-11-22" error={fieldState.error?.message} />}
      />
      <Controller
        control={control}
        name="pickup"
        render={({ field, fieldState }) => <TimeField {...field} label="Pick-up time" error={fieldState.error?.message} />}
      />
      <Controller
        control={control}
        name="leavesAt"
        render={({ field, fieldState }) => <DateTimeField {...field} label="Leaving" today="2026-11-22" error={fieldState.error?.message} />}
      />
    </>
  );
}

let api: ReturnType<typeof useForm<Values>>;

function Form({ onSubmit }: { onSubmit: (values: Values) => void }) {
  const form = useForm<Values>({ defaultValues: { startDate: '', pickup: '', leavesAt: '' }, resolver: zodResolver(schema) });
  // The tests reach the form from outside, to read its state and to set values as a screen would.
  useEffect(() => {
    api = form;
  });
  return (
    <>
      <Fields control={form.control} />
      <Button label="Save" onPress={form.handleSubmit(onSubmit)} />
    </>
  );
}

const save = async () => {
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await advance(50);
};

describe('with react-hook-form, through a Controller and no adapter', () => {
  it('shows each field error under its own box and moves screen reader focus to the first one', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Form onSubmit={onSubmit} />);
    await save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Choose a start date')).toBeTruthy();
    expect(screen.getByText('Choose a pick-up time')).toBeTruthy();
    expect(screen.getByText('Choose when you leave')).toBeTruthy();
    // react-hook-form focuses the first field with an error through the ref: the handle moves screen reader focus.
    expect(AccessibilityInfo.setAccessibilityFocus).toHaveBeenCalledWith(7);
    expect(screen.getByTestId('date-field-box').props.accessibilityHint).toBe('Choose a start date');
  });

  it('collects what the three pickers give and submits it', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Form onSubmit={onSubmit} />);

    await fireEvent.press(screen.getByTestId('date-field-box'));
    await advance(400);
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-24'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(screen.getByText('Tue 24 Nov 2026')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('time-field-box'));
    await advance(400);
    await fireEvent(screen.getByTestId('time-wheel-hours-list'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 7 * WHEEL_ITEM } } });
    await fireEvent(screen.getByTestId('time-wheel-minutes-list'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 6 * WHEEL_ITEM } } });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(screen.getByText('07:30')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('datetime-field-box'));
    await advance(400);
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-25'));
    await fireEvent(screen.getByTestId('time-wheel-hours-list'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 18 * WHEEL_ITEM } } });
    await fireEvent(screen.getByTestId('time-wheel-minutes-list'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(500);
    expect(screen.getByText('Wed 25 Nov 2026, 18:00')).toBeTruthy();

    await save();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toEqual({
      startDate: '2026-11-24',
      pickup: '07:30',
      leavesAt: '2026-11-25T18:00:00+05:00',
    });
    expect(screen.queryByText('Choose a start date')).toBeNull();
  });

  it('marks a field as touched when its picker closes', async () => {
    await renderWithHosts(<Form onSubmit={jest.fn()} />);
    expect(api.formState.touchedFields.startDate).toBeUndefined();
    await fireEvent.press(screen.getByTestId('date-field-box'));
    await advance(400);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(500);
    expect(api.formState.touchedFields.startDate).toBe(true);
    expect(api.formState.touchedFields.pickup).toBeUndefined();
  });

  it('shows what the form sets from outside, and what a reset puts back', async () => {
    await renderWithHosts(<Form onSubmit={jest.fn()} />);
    await act(async () => {
      api.setValue('startDate', '2026-12-01');
      api.setValue('pickup', '06:15');
      api.setValue('leavesAt', '2026-12-01T09:00:00+05:00');
    });
    expect(screen.getByText('Tue 1 Dec 2026')).toBeTruthy();
    expect(screen.getByText('06:15')).toBeTruthy();
    expect(screen.getByText('Tue 1 Dec 2026, 09:00')).toBeTruthy();
    await act(async () => {
      api.reset();
    });
    expect(screen.getByText('Select date')).toBeTruthy();
    expect(screen.getByText('Select time')).toBeTruthy();
    expect(screen.getByText('Select date and time')).toBeTruthy();
  });
});
