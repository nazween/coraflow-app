import React, { useState } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { Sheet } from '@/ui';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import { DateField } from '../DateField';
import { DateTimeField } from '../DateTimeField';
import { TimeField } from '../TimeField';

const TODAY = '2026-11-22';

beforeEach(() => {
  // 14:05 on Sunday 22 November in Maldives.
  jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) });
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

type Kind = 'date' | 'time' | 'datetime';

/** A filter sheet, as a module screen would have, holding one of the fields. */
function FilterSheet({ kind, initial, onChange, onHostClose }: { kind: Kind; initial: string; onChange: (v: string) => void; onHostClose: () => void }) {
  const [open, setOpen] = useState(true);
  const [value, setValue] = useState(initial);
  const change = (next: string) => {
    onChange(next);
    setValue(next);
  };
  return (
    <Sheet
      visible={open}
      onClose={() => {
        onHostClose();
        setOpen(false);
      }}
      title="Filters"
    >
      <Text testID="host-content">Filter by date</Text>
      {kind === 'date' ? <DateField label="From" value={value} onChange={change} today={TODAY} /> : null}
      {kind === 'time' ? <TimeField label="From" value={value} onChange={change} /> : null}
      {kind === 'datetime' ? <DateTimeField label="From" value={value} onChange={change} today={TODAY} /> : null}
    </Sheet>
  );
}

describe('a field inside a sheet', () => {
  it('opens a DateField picker in place, keeping the host sheet, and Done keeps the day', async () => {
    const onChange = jest.fn();
    const onHostClose = jest.fn();
    await renderWithHosts(<FilterSheet kind="date" initial="2026-11-22" onChange={onChange} onHostClose={onHostClose} />);
    await advance(400);
    expect(screen.getByTestId('host-content')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('date-field-box'));
    await advance(400);
    expect(onHostClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('host-content')).toBeTruthy();
    expect(screen.getByTestId('date-field-inline')).toBeTruthy();
    expect(screen.getByTestId('date-field-box').props.accessibilityState).toMatchObject({ expanded: true });
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-25'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(400);
    expect(onChange).toHaveBeenCalledWith('2026-11-25');
    expect(screen.queryByTestId('date-field-inline')).toBeNull();
    expect(screen.getByTestId('host-content')).toBeTruthy();
    expect(onHostClose).not.toHaveBeenCalled();
  });

  it('closes the in-place picker without a change when the box is pressed again', async () => {
    const onChange = jest.fn();
    await renderWithHosts(<FilterSheet kind="date" initial="2026-11-22" onChange={onChange} onHostClose={() => {}} />);
    await advance(400);
    await fireEvent.press(screen.getByTestId('date-field-box'));
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-25'));
    await fireEvent.press(screen.getByTestId('date-field-box'));
    await advance(400);
    expect(screen.queryByTestId('date-field-inline')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens a TimeField picker in place', async () => {
    const onChange = jest.fn();
    const onHostClose = jest.fn();
    await renderWithHosts(<FilterSheet kind="time" initial="14:05" onChange={onChange} onHostClose={onHostClose} />);
    await advance(400);
    await fireEvent.press(screen.getByTestId('time-field-box'));
    await advance(400);
    expect(screen.getByTestId('time-field-inline')).toBeTruthy();
    expect(screen.getByTestId('host-content')).toBeTruthy();
    await fireEvent(screen.getByTestId('time-wheel-hours'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(400);
    expect(onChange).toHaveBeenCalledWith('15:05');
    expect(onHostClose).not.toHaveBeenCalled();
  });

  it('opens a DateTimeField picker in place', async () => {
    const onChange = jest.fn();
    const onHostClose = jest.fn();
    await renderWithHosts(<FilterSheet kind="datetime" initial="2026-11-22T14:05:00+05:00" onChange={onChange} onHostClose={onHostClose} />);
    await advance(400);
    await fireEvent.press(screen.getByTestId('datetime-field-box'));
    await advance(400);
    expect(screen.getByTestId('datetime-field-inline')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-24'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await advance(400);
    expect(onChange).toHaveBeenCalledWith('2026-11-24T14:05:00+05:00');
    expect(onHostClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('host-content')).toBeTruthy();
  });
});

describe('a field outside a sheet', () => {
  it('still opens its own sheet', async () => {
    await renderWithHosts(<DateField label="From" value="2026-11-22" onChange={() => {}} today={TODAY} />);
    await fireEvent.press(screen.getByTestId('date-field-box'));
    await advance(400);
    expect(screen.queryByTestId('date-field-inline')).toBeNull();
    expect(screen.getByTestId('date-field-sheet')).toBeTruthy();
  });
});
