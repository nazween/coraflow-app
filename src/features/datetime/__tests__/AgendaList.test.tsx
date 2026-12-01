import React, { createRef } from 'react';
import { RefreshControl, SectionList, Text as NativeText, View } from 'react-native';
import { act, screen, within } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { AGENDA_EMPTY_MESSAGE, AgendaList, agendaDayTitle, type AgendaListHandle, type AgendaListProps } from '../AgendaList';

interface Entry {
  id: string;
  title: string;
  starts: string | null;
}

const TODAY = '2026-11-22';

const ENTRIES: Entry[] = [
  { id: 'c', title: 'Beach cleanup', starts: '2026-11-24T08:00:00+05:00' },
  { id: 'a', title: 'Morning yoga', starts: '2026-11-22T06:30:00+05:00' },
  { id: 'b', title: 'Snorkel trip', starts: '2026-11-22T14:00:00+05:00' },
  { id: 'd', title: 'Team lunch', starts: '2026-11-23' },
];

function list(props: Partial<AgendaListProps<Entry>> = {}) {
  return (
    <AgendaList<Entry>
      items={ENTRIES}
      getDay={(entry) => entry.starts}
      keyExtractor={(entry) => entry.id}
      today={TODAY}
      renderItem={(entry) => (
        <View testID={`entry-${entry.id}`}>
          <NativeText>{entry.title}</NativeText>
        </View>
      )}
      {...props}
    />
  );
}

const headerTitles = () =>
  screen.getAllByRole('header').map((node) => String(within(node).getByText(/./).props.children));

describe.each(SCHEMES)('AgendaList in %s', (scheme, colors) => {
  it('groups the entries by day under headers in date order, keeping the order inside a day', async () => {
    await renderThemed(list(), { scheme });
    expect(headerTitles()).toEqual(['Today, Sun 22 Nov', 'Tomorrow, Mon 23 Nov', 'Tue 24 Nov']);
    const order = screen.getAllByTestId(/^entry-/).map((node) => node.props.testID);
    expect(order).toEqual(['entry-a', 'entry-b', 'entry-d', 'entry-c']);
  });

  it('gives each header an opaque background so it can stick over the entries, and tints today', async () => {
    await renderThemed(list(), { scheme });
    expect(flat(screen.getByTestId('agenda-header-2026-11-22').props.style)).toMatchObject({ backgroundColor: colors.bg });
    expect(flat(within(screen.getByTestId('agenda-header-2026-11-22')).getByText('Today, Sun 22 Nov').props.style)).toMatchObject({ color: colors.tealInk });
    expect(flat(within(screen.getByTestId('agenda-header-2026-11-24')).getByText('Tue 24 Nov').props.style)).toMatchObject({ color: colors.lagoon });
  });
});

describe('AgendaList', () => {
  it('has sticky headers', async () => {
    await renderThemed(list());
    // The list hands the places of the day headers (each section also takes a slot for its footer) to its scroll view, which pins them.
    expect(screen.getByTestId('agenda-list').props.stickyHeaderIndices).toEqual([0, 4, 7]);
  });

  it('reads each header as the long date, with "today" for today, and calls it a heading', async () => {
    await renderThemed(list());
    expect(screen.getByRole('header', { name: 'Sunday, 22 November 2026, today' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Monday, 23 November 2026' })).toBeTruthy();
  });

  it('files an ISO time under its Maldives day, whatever zone the text is in', async () => {
    const items = [
      { id: 'x', title: 'Late flight', starts: '2026-11-22T19:30:00Z' },
      { id: 'y', title: 'Evening', starts: '2026-11-23T09:00:00+05:00' },
    ];
    await renderThemed(list({ items }));
    const headers = screen.getAllByRole('header').map((node) => node.props.accessibilityLabel);
    expect(headers).toEqual(['Monday, 23 November 2026']);
    expect(screen.getAllByTestId(/^entry-/)).toHaveLength(2);
  });

  it('gives renderItem the item, its position in the items and its day', async () => {
    const renderItem = jest.fn((entry: Entry) => <NativeText>{entry.title}</NativeText>);
    await renderThemed(list({ renderItem }));
    expect(renderItem).toHaveBeenCalledWith(ENTRIES[1], { index: 1, day: '2026-11-22' });
    expect(renderItem).toHaveBeenCalledWith(ENTRIES[3], { index: 3, day: '2026-11-23' });
  });

  it('shows the empty-day message under a listed day with nothing in it', async () => {
    await renderThemed(list({ days: ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'] }));
    expect(screen.getAllByText(AGENDA_EMPTY_MESSAGE)).toHaveLength(2);
    expect(within(screen.getByTestId('agenda-empty-2026-11-25')).getByText('Nothing planned')).toBeTruthy();
    expect(screen.queryByTestId('agenda-empty-2026-11-22')).toBeNull();
    expect(screen.getAllByRole('header')).toHaveLength(5);
  });

  it('takes its own empty-day message', async () => {
    await renderThemed(list({ items: [], days: ['2026-11-22'], emptyMessage: 'No activities' }));
    expect(screen.getByText('No activities')).toBeTruthy();
    expect(screen.queryByText('Nothing planned')).toBeNull();
  });

  it('lists days in date order whatever order they were given in', async () => {
    await renderThemed(list({ items: [], days: ['2026-12-01', '2026-11-30', '2027-01-02'] }));
    expect(screen.getAllByRole('header').map((node) => node.props.accessibilityLabel)).toEqual([
      'Monday, 30 November 2026',
      'Tuesday, 1 December 2026',
      'Saturday, 2 January 2027',
    ]);
  });

  it('puts entries with no readable day last, under "No date"', async () => {
    const items: Entry[] = [...ENTRIES, { id: 'z', title: 'Someday', starts: null }, { id: 'w', title: 'Broken', starts: 'soon' }];
    await renderThemed(list({ items }));
    const headers = screen.getAllByRole('header').map((node) => node.props.accessibilityLabel);
    expect(headers[headers.length - 1]).toBe('No date');
    expect(within(screen.getByTestId('agenda-header-undated')).getByText('No date')).toBeTruthy();
    expect(screen.getByTestId('entry-z')).toBeTruthy();
    expect(screen.getByTestId('entry-w')).toBeTruthy();
  });

  it('shows its empty component when there is nothing at all', async () => {
    await renderThemed(list({ items: [], ListEmptyComponent: <NativeText>No entries yet</NativeText> }));
    expect(screen.getByText('No entries yet')).toBeTruthy();
  });

  it('shows a header and a footer, and leaves room at the bottom', async () => {
    await renderThemed(list({ ListHeaderComponent: <NativeText>Top</NativeText>, ListFooterComponent: <NativeText>Bottom</NativeText>, bottomInset: 90 }));
    expect(screen.getByText('Top')).toBeTruthy();
    expect(screen.getByText('Bottom')).toBeTruthy();
    expect(flat(screen.getByTestId('agenda-list').props.contentContainerStyle)).toMatchObject({ paddingBottom: 90 });
  });

  it('refreshes by pulling down and asks for more at the end', async () => {
    const onRefresh = jest.fn();
    const onEndReached = jest.fn();
    await renderThemed(list({ onRefresh, onEndReached, refreshing: true }));
    const refresh = screen.getByTestId('agenda-list').props.refreshControl;
    expect(refresh.type).toBe(RefreshControl);
    expect(refresh.props.refreshing).toBe(true);
    await act(async () => {
      refresh.props.onRefresh();
    });
    expect(onRefresh).toHaveBeenCalled();
    expect(screen.getByTestId('agenda-list').props.onEndReached).toBe(onEndReached);
  });

  it('has no pull to refresh without onRefresh', async () => {
    await renderThemed(list());
    expect(screen.getByTestId('agenda-list').props.refreshControl).toBeUndefined();
  });

  it('uses the real clock for "Today" when no day is given', async () => {
    jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 19, 30) });
    try {
      await renderThemed(list({ today: undefined }));
      // 19:30 UTC on the 22nd is already the 23rd in Maldives.
      expect(screen.getByText('Today, Mon 23 Nov')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('agendaDayTitle', () => {
  it('says Today, Tomorrow and Yesterday and leaves other days plain', () => {
    expect(agendaDayTitle('2026-11-22', TODAY)).toBe('Today, Sun 22 Nov');
    expect(agendaDayTitle('2026-11-23', TODAY)).toBe('Tomorrow, Mon 23 Nov');
    expect(agendaDayTitle('2026-11-21', TODAY)).toBe('Yesterday, Sat 21 Nov');
    expect(agendaDayTitle('2026-11-25', TODAY)).toBe('Wed 25 Nov');
    expect(agendaDayTitle('2026-11-25', '')).toBe('Wed 25 Nov');
    expect(agendaDayTitle('nope', TODAY)).toBe('');
  });
});

describe('scrollToDay', () => {
  it('scrolls the header of a listed day to the top, and the next later day when the day is not listed', async () => {
    const ref = createRef<AgendaListHandle>();
    const scroll = jest.spyOn(SectionList.prototype, 'scrollToLocation').mockImplementation(() => {});
    await renderThemed(<AgendaList<Entry> ref={ref} items={ENTRIES} getDay={(e) => e.starts} keyExtractor={(e) => e.id} today={TODAY} renderItem={() => null} />);
    expect(ref.current!.scrollToDay('2026-11-24')).toBe('2026-11-24');
    expect(scroll).toHaveBeenLastCalledWith({ sectionIndex: 2, itemIndex: 0, viewOffset: 0, viewPosition: 0, animated: true });
    expect(ref.current!.scrollToDay('2026-11-23', { animated: false })).toBe('2026-11-23');
    expect(scroll).toHaveBeenLastCalledWith({ sectionIndex: 1, itemIndex: 0, viewOffset: 0, viewPosition: 0, animated: false });
    // Not listed: the next later day.
    expect(ref.current!.scrollToDay('2026-11-20')).toBe('2026-11-22');
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ sectionIndex: 0 }));
    expect(ref.current!.scrollToDay('2026-12-01')).toBeNull();
    expect(ref.current!.scrollToDay('nope')).toBeNull();
    expect(scroll).toHaveBeenCalledTimes(3);
  });

  it('tries again when the list does not know the place yet', async () => {
    jest.useFakeTimers();
    try {
      const ref = createRef<AgendaListHandle>();
      const scroll = jest.spyOn(SectionList.prototype, 'scrollToLocation').mockImplementation(() => {});
      await renderThemed(<AgendaList<Entry> ref={ref} items={ENTRIES} getDay={(e) => e.starts} keyExtractor={(e) => e.id} today={TODAY} renderItem={() => null} />);
      ref.current!.scrollToDay('2026-11-24');
      expect(scroll).toHaveBeenCalledTimes(1);
      await act(async () => {
        screen.getByTestId('agenda-list').props.onScrollToIndexFailed({ index: 6, highestMeasuredFrameIndex: 2, averageItemLength: 50 });
        jest.advanceTimersByTime(150);
      });
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ sectionIndex: 2 }));
    } finally {
      jest.useRealTimers();
    }
  });
});
