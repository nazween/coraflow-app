/**
 * The shared pieces of the Settings screens: the switch row that saves as it is flipped (and the same row as a field of a form),
 * the "Saved" tick, the row of the top list, the number row, and the one-mark-for-many-switches hook.
 */
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text } from 'react-native';

import { renderWithApp } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { NumberRow, rangeText } from '../components/NumberRow';
import { SavedTick } from '../components/SavedTick';
import { SettingsRow } from '../components/SettingsRow';
import { SwitchRow } from '../components/SwitchRow';
import { SAVED_TICK_MS, failureSentence, switchFailureMessage, useSaveQueue, useSaveStatus } from '../hooks';

beforeEach(() => {
  setHapticsEnabled(true);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const render = (ui: React.ReactElement) => renderWithApp(ui, { session: 'admin' });

describe('SwitchRow that saves on flip', () => {
  it('is one pressable row with the role switch, its title as the label, its description as the hint and its state', async () => {
    await render(<SwitchRow title="Holidays" subtitle="Show public holidays" value onSave={async () => undefined} />);

    const row = await screen.findByRole('switch', { name: 'Holidays' });
    expect(row.props.accessibilityHint).toBe('Show public holidays');
    expect(row.props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    // At least the 58 pt of a list row, so far above the 44 pt minimum for a control.
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ minHeight: 58 });
  });

  it('moves at once, shows a spinner while the request is out, then the Saved tick', async () => {
    const save = deferred<void>();
    const onSave = jest.fn(() => save.promise);
    await render(<SwitchRow title="Holidays" value={false} onSave={onSave} />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Holidays' }));

    expect(onSave).toHaveBeenCalledWith(true);
    expect(Haptics.selectionAsync).toHaveBeenCalled();
    // The switch is already on, though the value it was given is still off.
    expect(screen.getByRole('switch', { name: 'Holidays' }).props.accessibilityState).toMatchObject({ checked: true, busy: true });
    expect(screen.getByLabelText('Saving')).toBeTruthy();
    expect(screen.queryByText('Saved')).toBeNull();

    await act(async () => {
      save.resolve();
    });
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(screen.queryByLabelText('Saving')).toBeNull();
  });

  it('ignores a second press while the first is out', async () => {
    const save = deferred<void>();
    const onSave = jest.fn(() => save.promise);
    await render(<SwitchRow title="Holidays" value={false} onSave={onSave} />);

    const row = await screen.findByRole('switch', { name: 'Holidays' });
    await fireEvent.press(row);
    await fireEvent.press(screen.getByRole('switch', { name: 'Holidays' }));

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('springs back to the value it was given, with an error haptic and the mockup toast, when the save fails', async () => {
    const onSave = jest.fn(() => Promise.reject(new Error('no')));
    await render(<SwitchRow title="Holidays" value={false} onSave={onSave} />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Holidays' }));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Holidays' }).props.accessibilityState.checked).toBe(false));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('still plays the error haptic and the toast when the save fails after the row has gone', async () => {
    const save = deferred<void>();
    const onSave = jest.fn(() => save.promise);
    function Holder() {
      const [shown, setShown] = useState(true);
      return (
        <>
          {shown ? <SwitchRow title="Holidays" value={false} onSave={onSave} /> : <Text>Left the screen</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel="Leave" onPress={() => setShown(false)} />
        </>
      );
    }
    await render(<Holder />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Holidays' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText('Left the screen')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Holidays' })).toBeNull();

    await act(async () => {
      save.reject(new Error('no'));
    });
    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
  });

  it('can leave the tick to the screen (the Mobile menu shows one for the whole list)', async () => {
    const onSave = jest.fn(async () => undefined);
    await render(<SwitchRow title="Holidays" value={false} tick={false} onSave={onSave} />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Holidays' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.queryByLabelText('Saving')).toBeNull();
  });

  it('does nothing when it is disabled', async () => {
    const onSave = jest.fn(async () => undefined);
    await render(<SwitchRow title="Holidays" value={false} disabled onSave={onSave} />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Holidays' }));

    expect(onSave).not.toHaveBeenCalled();
    const row = screen.getByRole('switch', { name: 'Holidays' });
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    // Dimmed once, by the row: the track inside is not dimmed again, so its on/off state stays readable.
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ opacity: 0.5 });
    const track = screen.getByTestId('switch-row-track', { includeHiddenElements: true });
    expect(track.props.accessibilityState).toMatchObject({ disabled: false });
    expect(StyleSheet.flatten(track.props.style).opacity ?? 1).toBe(1);
  });
});

describe('SwitchRow as a field of a form', () => {
  it('only reports the new value: no request, no spinner, no tick', async () => {
    const onChange = jest.fn();
    await render(<SwitchRow title="Require a lead time" value={false} onChange={onChange} />);

    await fireEvent.press(await screen.findByRole('switch', { name: 'Require a lead time' }));

    expect(onChange).toHaveBeenCalledWith(true);
    expect(screen.queryByLabelText('Saving')).toBeNull();
    expect(screen.queryByText('Saved')).toBeNull();
    // The form owns the value, so the row shows the value it is given.
    expect(screen.getByRole('switch', { name: 'Require a lead time' }).props.accessibilityState.checked).toBe(false);
  });
});

describe('SavedTick', () => {
  it('draws nothing while idle, a spinner while saving and the tick with "Saved" once saved', async () => {
    const { rerender } = await render(<SavedTick status="idle" />);
    expect(screen.queryByTestId('saved-tick')).toBeNull();

    rerender(<SavedTick status="saving" />);
    expect(await screen.findByLabelText('Saving')).toBeTruthy();

    rerender(<SavedTick status="saved" />);
    const tick = await screen.findByLabelText('Saved');
    expect(tick.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('says "Saved" out loud on iOS, where a live region does nothing', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    try {
      const { rerender } = await render(<SavedTick status="saving" />);
      expect(announce).not.toHaveBeenCalled();
      rerender(<SavedTick status="saved" />);
      await screen.findByLabelText('Saved');
      expect(announce).toHaveBeenCalledWith('Saved');
    } finally {
      announce.mockRestore();
    }
  });
});

describe('SettingsRow', () => {
  it('is a button named by its title, with the sub-line as the hint and a pill before the chevron', async () => {
    const onPress = jest.fn();
    await render(<SettingsRow title="Calendar" icon="cal" subtitle="4 of 5 calendar items shown" onPress={onPress} />);

    const row = await screen.findByRole('button', { name: 'Calendar' });
    expect(row.props.accessibilityHint).toBe('4 of 5 calendar items shown');
    expect(screen.getByText('4 of 5 calendar items shown')).toBeTruthy();
    expect(StyleSheet.flatten(typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style)).toMatchObject({ minHeight: 58 });

    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows a skeleton in place of the sub-line while it loads, and says it is busy', async () => {
    await render(<SettingsRow title="Calendar" icon="cal" loading subtitle="never shown" testID="row" onPress={() => undefined} />);

    expect(await screen.findByTestId('row-skeleton', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('never shown')).toBeNull();
    expect(screen.getByRole('button', { name: 'Calendar' }).props.accessibilityState).toMatchObject({ busy: true });
  });
});

describe('NumberRow', () => {
  const rule = { min: 5, max: 1440 };

  it('says the range under a typed field, and the message instead when there is one', async () => {
    const { rerender } = await render(
      <NumberRow title="Session timeout" description="Signed out after this long." unit="minutes" rule={rule} value="120" onChange={() => undefined} />,
    );
    expect(await screen.findByText('Signed out after this long. 5 to 1440 minutes.')).toBeTruthy();
    expect(screen.getByLabelText('Session timeout').props.keyboardType).toBe('number-pad');

    rerender(
      <NumberRow title="Session timeout" unit="minutes" rule={rule} value="4" error="Enter a whole number from 5 to 1440." onChange={() => undefined} />,
    );
    expect(await screen.findByText('Enter a whole number from 5 to 1440.')).toBeTruthy();
  });

  it('reports typed text as text', async () => {
    const onChange = jest.fn();
    await render(<NumberRow title="Session timeout" rule={rule} value="120" onChange={onChange} />);

    await fireEvent.changeText(await screen.findByLabelText('Session timeout'), '45');

    expect(onChange).toHaveBeenCalledWith('45');
  });

  it('is a stepper for a small range, with buttons named for what they change, and it stays inside the range', async () => {
    const onChange = jest.fn();
    await render(<NumberRow title="Wrong code tries" variant="stepper" rule={{ min: 1, max: 10 }} value="10" onChange={onChange} />);

    const more = await screen.findByRole('button', { name: 'One more Wrong code tries' });
    expect(more.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'One less Wrong code tries' }));
    expect(onChange).toHaveBeenCalledWith('9');
  });

  it('writes a range the way people say it', () => {
    expect(rangeText({ min: 5, max: 1440 }, 'minutes')).toBe('5 to 1440 minutes');
    expect(rangeText({ min: 1, max: 10 })).toBe('1 to 10');
  });
});

describe('useSaveStatus', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a spinner while a save is out, then the tick, then goes quiet', async () => {
    jest.useFakeTimers();
    const { result } = await renderHook(() => useSaveStatus());
    expect(result.current.status).toBe('idle');
    const save = deferred<string>();

    let outcome: Promise<string> | undefined;
    await act(async () => {
      outcome = result.current.track(() => save.promise);
    });
    expect(result.current.status).toBe('saving');

    await act(async () => {
      save.resolve('done');
      await outcome;
    });
    expect(result.current.status).toBe('saved');

    await act(async () => {
      jest.advanceTimersByTime(SAVED_TICK_MS + 10);
    });
    expect(result.current.status).toBe('idle');
  });

  it('keeps the spinner until the last of several saves is back', async () => {
    const { result } = await renderHook(() => useSaveStatus());
    const first = deferred<void>();
    const second = deferred<void>();
    let a: Promise<void> | undefined;
    let b: Promise<void> | undefined;
    await act(async () => {
      a = result.current.track(() => first.promise);
      b = result.current.track(() => second.promise);
    });

    await act(async () => {
      first.resolve();
      await a;
    });
    expect(result.current.status).toBe('saving');

    await act(async () => {
      second.resolve();
      await b;
    });
    expect(result.current.status).toBe('saved');
  });

  it('ends the spinner without a tick when the last save fails, and passes the failure on', async () => {
    const { result } = await renderHook(() => useSaveStatus());
    const failing = deferred<void>();
    let outcome: Promise<void> | undefined;
    await act(async () => {
      outcome = result.current.track(() => failing.promise);
      // The failure is handled below; this keeps it from being reported as unhandled meanwhile.
      outcome.catch(() => undefined);
    });

    await act(async () => {
      failing.reject(new Error('no'));
      await expect(outcome).rejects.toThrow('no');
    });

    expect(result.current.status).toBe('idle');
  });
});

describe('useSaveQueue', () => {
  it('runs jobs one after the other, in order, and a failed job does not stop the ones behind it', async () => {
    const { result } = await renderHook(() => useSaveQueue());
    const log: string[] = [];
    const slow = deferred<void>();

    const a = result.current(async () => {
      log.push('a start');
      await slow.promise;
      log.push('a end');
    });
    const b = result.current(async () => {
      log.push('b');
      throw new Error('b failed');
    });
    b.catch(() => undefined);
    const c = result.current(async () => {
      log.push('c');
      return 'c done';
    });

    await Promise.resolve();
    expect(log).toEqual(['a start']);
    slow.resolve();
    await a;
    await expect(b).rejects.toThrow('b failed');
    await expect(c).resolves.toBe('c done');
    expect(log).toEqual(['a start', 'a end', 'b', 'c']);
  });
});

describe('the sentences of a failed save', () => {
  it('say the rate limit in its own words, and the mockup sentence for a switch', () => {
    const limited = Object.assign(new Error('slow down'), { name: 'ApiError', status: 429, code: 'rate_limited' });
    expect(switchFailureMessage(limited)).toBe('Try again in a minute.');
    expect(failureSentence(limited)).toBe('Try again in a minute.');
    expect(switchFailureMessage(new Error('anything'))).toBe("Couldn't save. Check your connection.");
  });
});
