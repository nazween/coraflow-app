import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Text } from 'react-native';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { ApiError } from '@/lib/api';
import { NavBar, Screen } from '@/ui';
import { SCHEMES, renderThemed, themed } from '@/ui/primitives/testing';

import { CursorList, type CursorListProps } from '../CursorList';

type Row = { id: number; name: string };

// Query results and FlashList's layout land between two awaits of a test, so React prints "not wrapped in act(...)" for them.
// Those lines say nothing about the list: drop them, and let every other console error through (as the harness does).
beforeEach(() => {
  const original = console.error;
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('not wrapped in act(')) return;
    original(...args);
  });
});
afterEach(() => jest.restoreAllMocks());

const HIDDEN = { includeHiddenElements: true } as const;

/** A fresh cache per test, with no retries, so an error shows at once. */
function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 30_000 } } });
}

const rows = (from: number, count: number): Row[] => Array.from({ length: count }, (_, i) => ({ id: from + i, name: `Person ${from + i}` }));

function pages(...sizes: number[]) {
  // Page n starts where the last one ended; every page but the last carries a cursor.
  let start = 1;
  const answers = sizes.map((size, index) => {
    const answer = { data: rows(start, size), meta: { next_cursor: index < sizes.length - 1 ? `c${index + 1}` : null } };
    start += size;
    return answer;
  });
  return jest.fn(async (cursor: string | undefined) => answers[cursor ? Number(cursor.slice(1)) : 0]);
}

function List(props: Partial<CursorListProps<Row>> & Pick<CursorListProps<Row>, 'fetchPage'>) {
  return (
    <CursorList<Row>
      queryKey={['workflow_test', 'list']}
      keyExtractor={(row) => String(row.id)}
      renderItem={({ item }) => <Text>{item.name}</Text>}
      empty={{ title: 'All caught up', message: 'New passes will appear here.' }}
      {...props}
    />
  );
}

async function renderList(props: Parameters<typeof List>[0], options: Parameters<typeof renderThemed>[1] = {}) {
  const queries = client();
  const view = await renderThemed(
    <QueryClientProvider client={queries}>
      <List {...props} />
    </QueryClientProvider>,
    options,
  );
  return { queries, view };
}

describe('CursorList does not know the API client', () => {
  it('imports nothing from src/lib/api and nothing from src/modules', () => {
    for (const file of ['CursorList.tsx', 'index.ts', 'CollapsingItem.tsx']) {
      const source = readFileSync(join(__dirname, '..', file), 'utf8');
      expect(source).not.toMatch(/from '@\/lib\/api'/);
      expect(source).not.toMatch(/from '@\/modules/);
    }
  });
});

describe.each(SCHEMES)('CursorList in %s', (scheme) => {
  it('shows skeleton rows while the first page loads, then the rows', async () => {
    let finish!: (value: { data: Row[]; meta: { next_cursor: null } }) => void;
    const fetchPage = jest.fn(() => new Promise<{ data: Row[]; meta: { next_cursor: null } }>((resolve) => (finish = resolve)));
    await renderList({ fetchPage, skeletonCount: 4 }, { scheme });

    expect(screen.getByTestId('cursor-list-skeleton', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('All caught up')).toBeNull();

    await act(async () => finish({ data: rows(1, 2), meta: { next_cursor: null } }));
    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(screen.getByText('Person 2')).toBeTruthy();
    expect(screen.queryByTestId('cursor-list-skeleton', HIDDEN)).toBeNull();
  });

  it('draws as many skeleton rows as it is told', async () => {
    const fetchPage = jest.fn(() => new Promise<never>(() => undefined));
    await renderList({ fetchPage, skeletonCount: 3 }, { scheme });
    // Each skeleton row has a circle for the person and two bars; three rows, so three circles.
    expect(screen.getAllByTestId('skeleton', HIDDEN).filter((node) => node.props.style?.borderRadius === 22 || (Array.isArray(node.props.style) && node.props.style.some((s: { borderRadius?: number }) => s?.borderRadius === 22)))).toHaveLength(3);
  });

  it('shows the header above the rows, and above the empty state too', async () => {
    const fetchPage = pages(2);
    await renderList({ fetchPage, header: <Text>Pending 2</Text> }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(screen.getByText('Pending 2')).toBeTruthy();
  });

  it('shows the empty state with its words when there are no rows', async () => {
    const fetchPage = jest.fn(async () => ({ data: [] as Row[], meta: { next_cursor: null } }));
    await renderList({ fetchPage, header: <Text>Filters</Text> }, { scheme });

    expect(await screen.findByText('All caught up')).toBeTruthy();
    expect(screen.getByText('New passes will appear here.')).toBeTruthy();
    expect(screen.getByText('Filters')).toBeTruthy();
    expect(screen.queryByTestId('cursor-list-skeleton', HIDDEN)).toBeNull();
  });

  it('shows "Try again" on an error, and the rows after a retry that works', async () => {
    const fetchPage = jest
      .fn()
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'server_error', message: 'Something broke.' }))
      .mockResolvedValue({ data: rows(1, 2), meta: { next_cursor: null } });
    await renderList({ fetchPage, errorTitle: "Couldn't load exit passes" }, { scheme });

    expect(await screen.findByText("Couldn't load exit passes")).toBeTruthy();
    expect(screen.queryByText('All caught up')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Couldn't load exit passes")).toBeNull();
  });

  it('shows the forbidden state, without a retry, for a 403', async () => {
    const fetchPage = jest.fn().mockRejectedValue(new ApiError({ status: 403, code: 'forbidden', message: 'No.' }));
    await renderList({ fetchPage }, { scheme });

    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByTestId('cursor-list-error', HIDDEN)).toBeNull();
  });

  it('says so, instead of showing skeletons for ever, when the phone is offline and nothing is cached', async () => {
    onlineManager.setOnline(false);
    try {
      const fetchPage = jest.fn(async () => ({ data: rows(1, 2), meta: { next_cursor: null } }));
      await renderList({ fetchPage }, { scheme });

      expect(await screen.findByText('Check your connection and try again.')).toBeTruthy();
      expect(screen.queryByTestId('cursor-list-skeleton', HIDDEN)).toBeNull();
      expect(fetchPage).not.toHaveBeenCalled();

      // The connection comes back: the paused read runs and the rows appear.
      await act(async () => {
        onlineManager.setOnline(true);
      });
      expect(await screen.findByText('Person 1')).toBeTruthy();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('keeps the rows on screen when a refresh fails', async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ data: rows(1, 2), meta: { next_cursor: null } })
      .mockRejectedValue(new ApiError({ status: 503, code: 'busy', message: 'Busy.' }));
    const { queries } = await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();

    await act(async () => {
      await queries.refetchQueries({ queryKey: ['workflow_test', 'list'] }).catch(() => undefined);
    });
    expect(screen.getByText('Person 1')).toBeTruthy();
    expect(screen.queryByTestId('cursor-list-error', HIDDEN)).toBeNull();
  });

  it('takes the cached rows away and shows the forbidden state when a refresh answers 403', async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ data: rows(1, 2), meta: { next_cursor: null } })
      .mockRejectedValue(new ApiError({ status: 403, code: 'forbidden', message: 'No.' }));
    const { queries } = await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();

    await act(async () => {
      await queries.refetchQueries({ queryKey: ['workflow_test', 'list'] }).catch(() => undefined);
    });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByText('Person 1', HIDDEN)).toBeNull();
    expect(screen.queryByText('Person 2', HIDDEN)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('refreshes from the first page on pull to refresh, with the spinner on while it runs', async () => {
    let finish!: (value: { data: Row[]; meta: { next_cursor: null } }) => void;
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ data: rows(1, 2), meta: { next_cursor: null } })
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();

    const refreshControl = () => screen.getByTestId('cursor-list').props.refreshControl;
    expect(refreshControl().props.refreshing).toBe(false);
    await act(async () => {
      refreshControl().props.onRefresh();
    });
    expect(refreshControl().props.refreshing).toBe(true);
    expect(fetchPage).toHaveBeenLastCalledWith(undefined, expect.anything());

    await act(async () => finish({ data: rows(5, 1), meta: { next_cursor: null } }));
    await waitFor(() => expect(refreshControl().props.refreshing).toBe(false));
    expect(await screen.findByText('Person 5')).toBeTruthy();
  });

  it('loads the next page when the list reaches its end, and stops when there is no cursor left', async () => {
    // 20 rows of 100 pt in the 900 pt test viewport: the end is not in reach until the list is scrolled.
    const fetchPage = pages(20, 2);
    await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(fetchPage).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent(screen.getByTestId('cursor-list'), 'endReached');
    });
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
    expect(fetchPage).toHaveBeenLastCalledWith('c1', expect.anything());
    await waitFor(() => expect(screen.queryByLabelText('Loading more')).toBeNull());

    // The last page had no cursor: reaching the end again asks for nothing.
    await act(async () => {
      fireEvent(screen.getByTestId('cursor-list'), 'endReached');
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('shows a spinner at the end while the next page loads, and asks only once for it', async () => {
    let finish!: (value: { data: Row[]; meta: { next_cursor: null } }) => void;
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ data: rows(1, 20), meta: { next_cursor: 'c1' } })
      .mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();

    await act(async () => {
      fireEvent(screen.getByTestId('cursor-list'), 'endReached');
    });
    expect(await screen.findByLabelText('Loading more')).toBeTruthy();
    await act(async () => {
      fireEvent(screen.getByTestId('cursor-list'), 'endReached');
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);

    await act(async () => finish({ data: rows(21, 1), meta: { next_cursor: null } }));
    await waitFor(() => expect(screen.queryByLabelText('Loading more')).toBeNull());
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('keeps the rows and offers a retry when the next page fails', async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ data: rows(1, 20), meta: { next_cursor: 'c1' } })
      .mockRejectedValueOnce(new ApiError({ status: 500, code: 'server_error', message: 'Broke.' }))
      .mockResolvedValue({ data: rows(21, 1), meta: { next_cursor: null } });
    await renderList({ fetchPage }, { scheme });
    expect(await screen.findByText('Person 1')).toBeTruthy();

    await act(async () => {
      fireEvent(screen.getByTestId('cursor-list'), 'endReached');
    });
    expect(await screen.findByText("Couldn't load more.")).toBeTruthy();
    expect(screen.getByText('Person 3')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText("Couldn't load more.")).toBeNull());
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenLastCalledWith('c1', expect.anything());
  });

  it('works inside a Screen that scrolls its list, padding the content under the bar', async () => {
    const fetchPage = pages(2);
    const queries = client();
    await renderThemed(
      <QueryClientProvider client={queries}>
        <Screen scroll="list" navBar={<NavBar title="Exit passes" />}>
          <List fetchPage={fetchPage} />
        </Screen>
      </QueryClientProvider>,
      { scheme },
    );
    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(screen.getByTestId('cursor-list').props.contentContainerStyle).toBeDefined();
  });

  it('puts 16 pt at the sides of the content, or what the screen asks for', async () => {
    const fetchPage = pages(1);
    const queries = client();
    await renderThemed(
      <QueryClientProvider client={queries}>
        <List fetchPage={fetchPage} contentContainerStyle={{ paddingHorizontal: 0, paddingBottom: 24 }} />
      </QueryClientProvider>,
      { scheme },
    );
    expect(await screen.findByText('Person 1')).toBeTruthy();
    const style = screen.getByTestId('cursor-list').props.contentContainerStyle;
    expect(style).toMatchObject({ paddingHorizontal: 0, paddingBottom: 24 });
    await screen.rerender(
      themed(
        <QueryClientProvider client={queries}>
          <List fetchPage={fetchPage} />
        </QueryClientProvider>,
        { scheme },
      ),
    );
    expect(screen.getByTestId('cursor-list').props.contentContainerStyle).toMatchObject({ paddingHorizontal: 16 });
  });
});
