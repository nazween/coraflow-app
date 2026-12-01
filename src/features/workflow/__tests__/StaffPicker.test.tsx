import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { ApiError } from '@/lib/api';
import { PressableScale } from '@/ui';
import { sheetStore } from '@/ui/overlays/overlayStore';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES } from '@/ui/primitives/testing';
import { duration } from '@/ui/theme';

import { SEARCH_DEBOUNCE_MS, StaffPicker, type StaffPickerProps } from '../StaffPicker';
import type { Person } from '../types';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the Sheet's own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const ALEX: Person = { id: 1, staff_id: 'TEST0001', name: 'Alex Example', department: 'Front Office', position: 'Guest Relations' };
const SAM: Person = { id: 2, staff_id: 'TEST0002', name: 'Sam Sample', department: 'Front Office', position: 'Receptionist' };
const ROBIN: Person = { id: 3, staff_id: 'TEST0003', name: 'Robin Placeholder', department: 'Housekeeping', position: null };
const EVERYONE = [ALEX, SAM, ROBIN];

const EXIT = duration.sheet + 60;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** The search a module passes in: it answers the people whose name or staff ID contains the text. */
function makeSearch() {
  return jest.fn(async (query: string): Promise<Person[]> => {
    const q = query.toLowerCase();
    return EVERYONE.filter((person) => q === '' || person.name.toLowerCase().includes(q) || person.staff_id.toLowerCase().includes(q));
  });
}

function Owner(props: Partial<StaffPickerProps> & { search: StaffPickerProps['search']; initial?: boolean }) {
  const { initial = true, onClose, ...rest } = props;
  const [open, setOpen] = useState(initial);
  return (
    <>
      <PressableScale accessibilityLabel="Add people" onPress={() => setOpen(true)} />
      <StaffPicker
        {...rest}
        visible={open}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      />
    </>
  );
}

const settle = () => advance(0);
const field = () => screen.getByPlaceholderText('Search by name or staff ID');
const type = async (text: string) => {
  await fireEvent.changeText(field(), text);
};
const row = (person: Person) => screen.getByRole('checkbox', { name: new RegExp(`^${person.name}`) });

describe.each(SCHEMES)('StaffPicker in %s', (scheme) => {
  it('opens as a large sheet with a search field and the first search, with an empty text', async () => {
    const search = makeSearch();
    await renderWithHosts(<Owner search={search} />, { scheme });
    await settle();

    expect(screen.getByText('Choose a person')).toBeTruthy();
    expect(field()).toBeTruthy();
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('', expect.any(AbortSignal));
    for (const person of EVERYONE) expect(screen.getByText(person.name)).toBeTruthy();
    expect(screen.getByText('Front Office · Guest Relations · TEST0001')).toBeTruthy();
    expect(sheetStore.get().entry?.detents).toEqual(['large']);
  });

  it('shows skeleton rows while the search is running', async () => {
    let finish!: (people: Person[]) => void;
    const search = jest.fn(() => new Promise<Person[]>((resolve) => (finish = resolve)));
    await renderWithHosts(<Owner search={search} />, { scheme });
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    await act(async () => finish([ALEX]));
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(screen.getByText('Alex Example')).toBeTruthy();
  });

  it('waits 300 ms after the last key before it searches, and searches once for what was typed', async () => {
    const search = makeSearch();
    await renderWithHosts(<Owner search={search} />, { scheme });
    await settle();
    search.mockClear();

    await type('a');
    await advance(100);
    await type('al');
    await advance(100);
    await type('ale');
    await advance(SEARCH_DEBOUNCE_MS - 1);
    expect(search).not.toHaveBeenCalled();
    expect(SEARCH_DEBOUNCE_MS).toBe(300);

    await advance(2);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('ale', expect.any(AbortSignal));
    expect(screen.getByText('Alex Example')).toBeTruthy();
    expect(screen.queryByText('Sam Sample')).toBeNull();
  });

  it('ignores an answer that comes back after a newer search has started', async () => {
    const resolvers: Record<string, (people: Person[]) => void> = {};
    const search = jest.fn((query: string) => new Promise<Person[]>((resolve) => (resolvers[query] = resolve)));
    await renderWithHosts(<Owner search={search} />, { scheme });
    await type('sa');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    expect(search).toHaveBeenCalledWith('sa', expect.any(AbortSignal));

    await type('sam');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    await act(async () => resolvers.sam([SAM]));
    // The slower, older search answers last: it must not replace the newer one.
    await act(async () => resolvers.sa([ALEX, SAM, ROBIN]));
    expect(screen.getByText('Sam Sample')).toBeTruthy();
    expect(screen.queryByText('Alex Example')).toBeNull();
  });

  it('aborts the search that is no longer wanted', async () => {
    const signals: AbortSignal[] = [];
    const search = jest.fn((_query: string, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<Person[]>(() => undefined);
    });
    await renderWithHosts(<Owner search={search} />, { scheme });
    await type('al');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
  });

  it('shows "No one found" when nothing matches, and the error state with a retry when the search fails', async () => {
    const search = jest
      .fn<Promise<Person[]>, [string]>()
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'server_error', message: 'Broke.' }))
      .mockResolvedValue([ALEX]);
    await renderWithHosts(<Owner search={search} />, { scheme });
    await settle();
    expect(screen.getByText('No one found')).toBeTruthy();
    expect(screen.getByText('Try a different name or staff ID.')).toBeTruthy();

    await type('zz');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    expect(screen.getByText("Couldn't search")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getByText('Alex Example')).toBeTruthy();
    expect(screen.queryByText("Couldn't search")).toBeNull();
  });

  it('does not offer the people the screen excludes', async () => {
    await renderWithHosts(<Owner search={makeSearch()} excludeStaffIds={['TEST0002']} />, { scheme });
    await settle();
    expect(screen.getByText('Alex Example')).toBeTruthy();
    expect(screen.queryByText('Sam Sample')).toBeNull();
  });

  it('waits for enough characters when minChars says so, and does not search before', async () => {
    const search = makeSearch();
    await renderWithHosts(<Owner search={search} minChars={2} />, { scheme });
    await settle();
    expect(search).not.toHaveBeenCalled();
    expect(screen.getByText('Type at least 2 letters to search.')).toBeTruthy();

    await type('s');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    expect(search).not.toHaveBeenCalled();
    await type('sa');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    expect(search).toHaveBeenCalledWith('sa', expect.any(AbortSignal));
  });

  it('starts clean when it opens again: no old text, and a search for the empty text', async () => {
    const search = makeSearch();
    await renderWithHosts(<Owner search={search} />, { scheme });
    await type('sam');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await advance(EXIT);

    search.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Add people' }));
    await settle();
    expect(field().props.value).toBe('');
    expect(search).toHaveBeenCalledWith('', expect.any(AbortSignal));
    expect(screen.getByText('Alex Example')).toBeTruthy();
  });
});

describe('single mode', () => {
  it('closes as soon as a person is tapped, and hands that person over', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Owner search={makeSearch()} onPick={onPick} onClose={onClose} />);
    await settle();

    await fireEvent.press(row(SAM));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(SAM);
    expect(onClose).toHaveBeenCalledTimes(1);
    await advance(EXIT);
    expect(screen.queryByTestId('sheet-panel')).toBeNull();
  });

  it('has no Done button and no counter', async () => {
    await renderWithHosts(<Owner search={makeSearch()} />);
    await settle();
    expect(screen.queryByText(/^Done/)).toBeNull();
  });

  it('closes without a pick when it is dismissed', async () => {
    const onPick = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Owner search={makeSearch()} onPick={onPick} onClose={onClose} />);
    await settle();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('multi mode', () => {
  it('keeps choosing, counts the choices on "Done (n)", and hands them over on Done', async () => {
    const onDone = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" onDone={onDone} onClose={onClose} />);
    await settle();
    expect(screen.getByText('Choose people')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done (0)' })).toBeTruthy();

    await fireEvent.press(row(ALEX));
    await fireEvent.press(row(ROBIN));
    expect(row(ALEX).props.accessibilityState).toMatchObject({ checked: true });
    expect(row(SAM).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('button', { name: 'Done (2)' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    // Tapping a chosen person takes them off again.
    await fireEvent.press(row(ALEX));
    expect(screen.getByRole('button', { name: 'Done (1)' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Done (1)' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith([ROBIN]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('starts with the people the screen passes, and keeps choices across searches', async () => {
    const onDone = jest.fn();
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" selected={[SAM]} onDone={onDone} />);
    await settle();
    expect(row(SAM).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('button', { name: 'Done (1)' })).toBeTruthy();

    // Search for someone else: Sam is no longer in the list, but is still chosen.
    await type('ale');
    await advance(SEARCH_DEBOUNCE_MS + 10);
    await fireEvent.press(row(ALEX));
    await fireEvent.press(screen.getByRole('button', { name: 'Done (2)' }));
    expect(onDone).toHaveBeenCalledWith([SAM, ALEX]);
  });

  it('stops at the maximum: the other rows are disabled and the screen says why', async () => {
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" max={2} />);
    await settle();
    expect(screen.getByText('0 of 2 chosen')).toBeTruthy();

    await fireEvent.press(row(ALEX));
    await fireEvent.press(row(SAM));
    expect(screen.getByText('2 of 2 chosen')).toBeTruthy();
    expect(screen.getByText('You can choose up to 2.')).toBeTruthy();
    expect(row(ROBIN).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row(ROBIN));
    expect(screen.getByRole('button', { name: 'Done (2)' })).toBeTruthy();

    // A chosen person can still be taken off, which frees a place.
    await fireEvent.press(row(SAM));
    expect(row(ROBIN).props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.queryByText('You can choose up to 2.')).toBeNull();
  });

  it('announces every choice to a screen reader', async () => {
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" max={3} />);
    await settle();
    await fireEvent.press(row(ALEX));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith('Alex Example chosen, 1 of 3');
    await fireEvent.press(row(SAM));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith('Sam Sample chosen, 2 of 3');
    await fireEvent.press(row(ALEX));
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenLastCalledWith('Alex Example removed, 1 of 3');
  });

  it('reads each person with their department and staff ID', async () => {
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" />);
    await settle();
    expect(screen.getByRole('checkbox', { name: 'Alex Example, Front Office · Guest Relations · TEST0001' })).toBeTruthy();
  });

  it('throws the choices away when it is dismissed', async () => {
    const onDone = jest.fn();
    await renderWithHosts(<Owner search={makeSearch()} mode="multi" onDone={onDone} />);
    await settle();
    await fireEvent.press(row(ALEX));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onDone).not.toHaveBeenCalled();
  });
});
