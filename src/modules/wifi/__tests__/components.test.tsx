/**
 * The small parts of the WiFi screen on their own: the pips, the code line, the note, the offline wrapper and the rows that fold away
 * when a device leaves. The screen's flows are in the WifiScreen tests.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { Text, View } from 'react-native';

import { renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';

import { CodeLine, LONG_CODE_LENGTH } from '../components/CodeLine';
import { DevicePips } from '../components/DevicePips';
import { NeedsConnection } from '../components/NeedsConnection';
import { UpdatingNote } from '../components/UpdatingNote';
import { mergeRows, useLeavingRows, type DeviceRowState } from '../components/useLeavingRows';
import { MASKED_CODE } from '../constants';
import type { WifiDevice } from '../types';

afterEach(() => {
  resetAllOverlays();
  setSystemReduceMotion(false);
});

const device = (mac: string, name = 'Test Device'): WifiDevice => ({
  key: mac,
  mac,
  macTail: `…${mac.slice(-8)}`,
  name,
  since: null,
  signingOut: false,
});

describe('DevicePips', () => {
  it('draws one pip for each slot, filled for each device in use, as one labelled image', async () => {
    await renderThemed(<DevicePips used={1} limit={3} />);

    const image = screen.getByRole('image', { name: '1 of 3 device slots in use' });
    expect(within(image).getAllByTestId('wifi-pip-on')).toHaveLength(1);
    expect(within(image).getAllByTestId('wifi-pip-off')).toHaveLength(2);
  });

  it('never fills more pips than there are slots, and never fewer than none', async () => {
    const { rerender } = await renderThemed(<DevicePips used={9} limit={2} />);
    expect(screen.getByRole('image', { name: '2 of 2 device slots in use' })).toBeTruthy();
    expect(screen.getAllByTestId('wifi-pip-on')).toHaveLength(2);

    await rerender(<DevicePips used={-3} limit={2} />);
    expect(screen.getByRole('image', { name: '0 of 2 device slots in use' })).toBeTruthy();
    expect(screen.queryAllByTestId('wifi-pip-on')).toHaveLength(0);
  });

  it('empties a pip when a device leaves', async () => {
    const { rerender } = await renderThemed(<DevicePips used={2} limit={2} />);
    expect(screen.getAllByTestId('wifi-pip-on')).toHaveLength(2);

    await rerender(<DevicePips used={1} limit={2} />);

    expect(screen.getAllByTestId('wifi-pip-on')).toHaveLength(1);
    expect(screen.getAllByTestId('wifi-pip-off')).toHaveLength(1);
    expect(screen.getByRole('image', { name: '1 of 2 device slots in use' })).toBeTruthy();
  });

  it('draws five slots narrower than three, so that all five fit beside the words', async () => {
    const { rerender } = await renderThemed(<DevicePips used={0} limit={3} />);
    const wide = (screen.getAllByTestId('wifi-pip-off')[0].props.style as { width: number }).width;

    await rerender(<DevicePips used={0} limit={5} />);
    const narrow = (screen.getAllByTestId('wifi-pip-off')[0].props.style as { width: number }).width;

    expect(screen.getAllByTestId('wifi-pip-off')).toHaveLength(5);
    expect(narrow).toBeLessThan(wide);
  });
});

describe('CodeLine', () => {
  it('shows ten dots and says "Code hidden" while hidden, and holds none of the code', async () => {
    await renderThemed(<CodeLine parts={['coral', 'moon', '47']} hidden />);

    expect(screen.getByText(MASKED_CODE)).toBeTruthy();
    expect(MASKED_CODE).toHaveLength(10);
    expect(screen.getByLabelText('Code hidden')).toBeTruthy();
    expect(screen.queryByText(/coral|moon|47/)).toBeNull();
  });

  it('shows the parts and reads them as words and digits when shown', async () => {
    await renderThemed(<CodeLine parts={['coral', 'moon', '47']} hidden={false} />);

    for (const part of ['coral', 'moon', '47']) expect(screen.getByText(part)).toBeTruthy();
    expect(screen.queryByText(MASKED_CODE)).toBeNull();
    expect(screen.getByLabelText('Your WiFi code: coral moon 4 7, typed as one word')).toBeTruthy();
  });

  it('dims the old code to 35% while a new one is being applied', async () => {
    await renderThemed(<CodeLine parts={['coral', 'moon', '47']} hidden={false} dimmed />);

    expect(screen.getByTestId('wifi-code').props.style).toMatchObject({ opacity: 0.35 });
  });

  it('draws a long code at 34 pt, and a short one at the display size of 40 pt', async () => {
    const sizeOf = (text: string) => {
      const style = screen.getByText(text).props.style as unknown[];
      return (Object.assign({}, ...style.flat(3).filter(Boolean)) as { fontSize: number }).fontSize;
    };
    const short = await renderThemed(<CodeLine parts={['coral', 'moon', '47']} hidden={false} />);
    expect(sizeOf('coral')).toBe(40);
    await short.unmount();

    const long = 'x'.repeat(LONG_CODE_LENGTH + 1);
    await renderThemed(<CodeLine parts={[long]} hidden={false} />);
    expect(sizeOf(long)).toBe(34);
  });

  it('shows the parts at once under Reduce Motion, with no travel', async () => {
    setSystemReduceMotion(true);
    await renderThemed(<CodeLine parts={['coral', 'moon', '47']} hidden={false} rise />, { reduceMotion: true });

    expect(screen.getByText('coral')).toBeTruthy();
    expect(screen.getByText('47')).toBeTruthy();
  });
});

describe('UpdatingNote', () => {
  it('says the old code works until the new one is applied', async () => {
    await renderThemed(<UpdatingNote hasOldCode takingLonger={false} />);

    expect(screen.getByText('Updating your WiFi code…')).toBeTruthy();
    expect(screen.getByText('Usually under a minute. Your old code works until then.')).toBeTruthy();
  });

  it('does not mention an old code when there was none, and says when it takes longer', async () => {
    const { rerender } = await renderThemed(<UpdatingNote hasOldCode={false} takingLonger={false} />);
    expect(screen.getByText('Usually under a minute.')).toBeTruthy();

    await rerender(<UpdatingNote hasOldCode={false} takingLonger />);
    expect(screen.getByText('This is taking longer than usual. Pull down to check again.')).toBeTruthy();
  });
});

describe('NeedsConnection', () => {
  it('is invisible while online: the control inside gets its own press', async () => {
    const onPress = jest.fn();
    await renderWithHosts(
      <NeedsConnection offline={false}>
        <Text onPress={onPress}>Inside</Text>
      </NeedsConnection>,
    );

    await fireEvent.press(screen.getByText('Inside'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Needs a connection')).toBeNull();
  });

  it('answers "Needs a connection" to a press that the greyed control inside ignores', async () => {
    await renderWithHosts(
      <NeedsConnection offline>
        <View testID="greyed" accessibilityRole="button" accessibilityState={{ disabled: true }}>
          <Text>Sign out</Text>
        </View>
      </NeedsConnection>,
    );

    await fireEvent.press(screen.getByText('Sign out'));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
  });
});

describe('the rows that fold away', () => {
  const a = device('AA:BB:CC:00:00:01', 'Alpha');
  const b = device('AA:BB:CC:00:00:02', 'Bravo');
  const c = device('AA:BB:CC:00:00:03', 'Charlie');
  const rowsOf = (list: WifiDevice[]): DeviceRowState[] => list.map((item) => ({ device: item, leaving: false }));

  it('keeps a device that vanished where it was, marked as leaving, and adds a new one', async () => {
    const merged = mergeRows(rowsOf([a, b]), [b, c]);

    expect(merged.map((row) => [row.device.name, row.leaving])).toEqual([
      ['Alpha', true],
      ['Bravo', false],
      ['Charlie', false],
    ]);
  });

  it('shows a device that came back as a plain row again, and keeps a leaving one leaving while it is still gone', async () => {
    const afterLeaving = mergeRows(rowsOf([a, b]), [b]);
    expect(afterLeaving.find((row) => row.device.name === 'Alpha')?.leaving).toBe(true);

    const still = mergeRows(afterLeaving, [b]);
    expect(still.find((row) => row.device.name === 'Alpha')?.leaving).toBe(true);

    const back = mergeRows(still, [a, b]);
    expect(back.map((row) => [row.device.name, row.leaving])).toEqual([
      ['Alpha', false],
      ['Bravo', false],
    ]);
  });

  it('holds the leaving row until its fold has ended, then drops it', async () => {
    function Probe({ list }: { list: WifiDevice[] }) {
      const { rows, drop } = useLeavingRows(list);
      return (
        <View>
          {rows.map((row) => (
            <Text key={row.device.key} testID={`row-${row.device.name}`} onPress={() => drop(row.device.key)}>
              {row.device.name}:{row.leaving ? 'leaving' : 'here'}
            </Text>
          ))}
        </View>
      );
    }
    const { rerender } = await render(<Probe list={[a, b]} />);
    expect(screen.getByText('Alpha:here')).toBeTruthy();

    await rerender(<Probe list={[b]} />);

    expect(screen.getByText('Alpha:leaving')).toBeTruthy();
    expect(screen.getByText('Bravo:here')).toBeTruthy();

    await fireEvent.press(screen.getByText('Alpha:leaving'));

    await waitFor(() => expect(screen.queryByTestId('row-Alpha')).toBeNull());
    expect(screen.getByText('Bravo:here')).toBeTruthy();
  });

  it('does not hold a row that was never there', async () => {
    function Probe({ list }: { list: WifiDevice[] }) {
      const { rows } = useLeavingRows(list);
      return <Text testID="count">{String(rows.length)}</Text>;
    }
    const { rerender } = await render(<Probe list={[]} />);
    expect(screen.getByTestId('count').props.children).toBe('0');

    await rerender(<Probe list={[a]} />);
    expect(screen.getByTestId('count').props.children).toBe('1');
  });
});
