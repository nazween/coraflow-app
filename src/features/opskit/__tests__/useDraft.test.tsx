import { act, renderHook } from '@testing-library/react-native';

import { kv, wipeUserData } from '@/lib/storage';

import { DRAFT_SAVE_DELAY_MS, useDraft } from '../useDraft';

interface Form {
  notes: string;
  count: number;
}
const INITIAL: Form = { notes: '', count: 0 };

/** Lets the pending promises of the storage mock settle, and moves fake time on. */
const settle = (ms = 0) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });

const stored = (key: string) => kv.get<{ v: unknown }>(`draft.${key}`);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useDraft', () => {
  it('starts from `initial`, then says it is ready when nothing was saved', async () => {
    const seen: { ready: boolean; draft: Form }[] = [];
    const { result } = await renderHook(() => {
      const state = useDraft('t1', INITIAL);
      seen.push({ ready: state.ready, draft: state.draft });
      return state;
    });
    // The very first render has not read the store yet.
    expect(seen[0]).toEqual({ ready: false, draft: INITIAL });

    await settle();
    expect(result.current.ready).toBe(true);
    expect(result.current.restored).toBe(false);
    expect(result.current.draft).toEqual(INITIAL);
  });

  it('shows a change at once and stores it 300 ms after the last one, only once', async () => {
    const { result } = await renderHook(() => useDraft('t2', INITIAL));
    await settle();
    const set = jest.spyOn(kv, 'set');

    await act(async () => result.current.setDraft({ notes: 'a', count: 1 }));
    expect(result.current.draft).toEqual({ notes: 'a', count: 1 });
    await settle(200);
    await act(async () => result.current.setDraft((previous) => ({ ...previous, notes: 'ab' })));
    await settle(299);
    expect(set).not.toHaveBeenCalled();
    expect(await stored('t2')).toBeNull();

    await settle(1);
    await settle();
    expect(DRAFT_SAVE_DELAY_MS).toBe(300);
    expect(set).toHaveBeenCalledTimes(1);
    expect(await stored('t2')).toEqual({ v: { notes: 'ab', count: 1 } });
    set.mockRestore();
  });

  it('brings a saved draft back when the screen opens again', async () => {
    const first = await renderHook(() => useDraft('t3', INITIAL));
    await settle();
    await act(async () => first.result.current.setDraft({ notes: 'keep me', count: 2 }));
    await settle(300);
    await settle();
    await first.unmount();

    const second = await renderHook(() => useDraft('t3', INITIAL));
    await settle();
    expect(second.result.current.draft).toEqual({ notes: 'keep me', count: 2 });
    expect(second.result.current.restored).toBe(true);
    expect(second.result.current.ready).toBe(true);
  });

  it('writes a waiting change when the screen goes away, so leaving loses nothing', async () => {
    const { result, unmount } = await renderHook(() => useDraft('t4', INITIAL));
    await settle();
    await act(async () => result.current.setDraft({ notes: 'typed just now', count: 3 }));
    await unmount();
    await settle();
    expect(await stored('t4')).toEqual({ v: { notes: 'typed just now', count: 3 } });
  });

  it('keeps what the person typed when the stored draft arrives later', async () => {
    // The read of the store is slow: the person types before it comes back.
    let release: (value: unknown) => void = () => {};
    const get = jest.spyOn(kv, 'get').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }) as never,
    );
    const { result } = await renderHook(() => useDraft('t5', INITIAL));
    expect(result.current.ready).toBe(false);

    await act(async () => result.current.setDraft({ notes: 'new', count: 1 }));
    await act(async () => {
      release({ v: { notes: 'old', count: 9 } });
      await Promise.resolve();
    });
    expect(result.current.draft).toEqual({ notes: 'new', count: 1 });
    expect(result.current.ready).toBe(true);
    expect(result.current.restored).toBe(false);
    get.mockRestore();
  });

  it('clear() resets to `initial`, removes the copy and drops a save that was waiting', async () => {
    await kv.set('draft.t6', { v: { notes: 'saved', count: 4 } });
    const { result } = await renderHook(() => useDraft('t6', INITIAL));
    await settle();
    expect(result.current.restored).toBe(true);

    await act(async () => result.current.setDraft({ notes: 'unsent', count: 5 }));
    await act(async () => {
      await result.current.clear();
    });
    expect(result.current.draft).toEqual(INITIAL);
    expect(result.current.restored).toBe(false);

    await settle(1000);
    expect(await stored('t6')).toBeNull();
  });

  it('keeps one draft per key, and loads the new one when the key changes', async () => {
    await kv.set('draft.a', { v: { notes: 'A', count: 1 } });
    await kv.set('draft.b', { v: { notes: 'B', count: 2 } });
    const { result, rerender } = await renderHook(({ id }: { id: string }) => useDraft(id, INITIAL), { initialProps: { id: 'a' } });
    await settle();
    expect(result.current.draft.notes).toBe('A');

    await act(async () => result.current.setDraft({ notes: 'A edited', count: 1 }));
    await rerender({ id: 'b' });
    await settle();
    expect(result.current.draft.notes).toBe('B');
    // The edit of the first key was written on the way out.
    expect(await stored('a')).toEqual({ v: { notes: 'A edited', count: 1 } });
    expect(await stored('b')).toEqual({ v: { notes: 'B', count: 2 } });
  });

  it('can hold a value that is false, 0 or null', async () => {
    const { result } = await renderHook(() => useDraft<boolean | null>('t7', null));
    await settle();
    await act(async () => result.current.setDraft(false));
    await settle(300);
    await settle();

    const again = await renderHook(() => useDraft<boolean | null>('t7', null));
    await settle();
    expect(again.result.current.draft).toBe(false);
    expect(again.result.current.restored).toBe(true);
  });

  it('does not crash when storage refuses the write', async () => {
    const { result } = await renderHook(() => useDraft('t8', INITIAL));
    await settle();
    const set = jest.spyOn(kv, 'set').mockRejectedValue(new Error('disk full'));
    await act(async () => result.current.setDraft({ notes: 'x', count: 1 }));
    await settle(300);
    await settle();
    expect(result.current.draft).toEqual({ notes: 'x', count: 1 });
    set.mockRestore();
  });
});

describe('useDraft and sign-out', () => {
  it('is emptied by the sign-out wipe', async () => {
    const { result } = await renderHook(() => useDraft('w1', INITIAL));
    await settle();
    await act(async () => result.current.setDraft({ notes: 'private', count: 1 }));
    await settle(300);
    await settle();
    expect(await stored('w1')).not.toBeNull();

    jest.useRealTimers();
    await wipeUserData();
    expect(await stored('w1')).toBeNull();
  });

  it('never writes an edit that was waiting when the person signed out, even when the screen unmounts afterwards', async () => {
    const { result, unmount } = await renderHook(() => useDraft('w2', INITIAL));
    await settle();
    await act(async () => result.current.setDraft({ notes: 'typed before sign-out', count: 1 }));

    // Sign-out: the wipe runs first, the screen is torn down after it.
    jest.useRealTimers();
    await wipeUserData();
    await unmount();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(await stored('w2')).toBeNull();
  });

  it('removes a draft whose write is still on its way when the wipe runs', async () => {
    const { result } = await renderHook(() => useDraft('w3', INITIAL));
    await settle();
    // Storage is slow: the write is started but has not finished when the wipe runs.
    let finish: () => void = () => {};
    const realSet = kv.set;
    const set = jest.spyOn(kv, 'set').mockImplementationOnce(
      (name, value) =>
        new Promise<void>((resolve) => {
          finish = () => {
            void realSet(name, value).then(resolve);
          };
        }),
    );
    await act(async () => result.current.setDraft({ notes: 'late', count: 1 }));
    await settle(300);
    expect(set).toHaveBeenCalledTimes(1);

    jest.useRealTimers();
    await wipeUserData();
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(await stored('w3')).toBeNull();
    set.mockRestore();
  });

  it('works for the next person: a draft written after the wipe is kept', async () => {
    jest.useRealTimers();
    await wipeUserData();
    jest.useFakeTimers();
    const { result } = await renderHook(() => useDraft('w4', INITIAL));
    await settle();
    await act(async () => result.current.setDraft({ notes: 'next person', count: 1 }));
    await settle(300);
    await settle();
    expect(await stored('w4')).toEqual({ v: { notes: 'next person', count: 1 } });
  });
});
