import { act, renderHook, waitFor } from '@testing-library/react-native';

import { getOutbox, requireOutbox, setOutbox } from '../instance';
import { createMemoryDb, createMemoryStore } from '../memoryDb';
import { createOutbox } from '../outbox';
import type { Outbox, OutboxEntry, SendResult } from '../types';
import { useOutbox } from '../useOutbox';

const USER = 'TEST0001';

function build(send: (entry: OutboxEntry) => Promise<SendResult> = async () => ({ status: 200 })) {
  let counter = 0;
  const session = { user: USER as string | null };
  const outbox = createOutbox({
    db: createMemoryDb(createMemoryStore()),
    send,
    now: Date.now,
    isOnline: () => true,
    getHandler: () => undefined,
    getUserId: () => session.user,
    newId: () => `e${++counter}`,
    autoFlush: false,
  });
  return { outbox, session };
}

const enqueue = (outbox: Outbox, module: string, kind = 'approve') =>
  outbox.enqueue({ module, kind, method: 'POST', path: '/x', body: {} });

afterEach(() => {
  setOutbox(null);
});

describe('outbox registry', () => {
  it('holds the outbox the shell registers', () => {
    expect(getOutbox()).toBeNull();
    expect(() => requireOutbox()).toThrow(/not set up/);
    const { outbox } = build();
    setOutbox(outbox);
    expect(getOutbox()).toBe(outbox);
    expect(requireOutbox()).toBe(outbox);
  });
});

describe('useOutbox', () => {
  it('is empty and not loaded while no outbox is registered', async () => {
    const { result } = await renderHook(() => useOutbox('exit_pass'));
    expect(result.current).toEqual({ pending: 0, entries: [], loaded: false });
  });

  it('shows the pending count and the entries of one module', async () => {
    const { outbox } = build();
    await enqueue(outbox, 'exit_pass');
    await enqueue(outbox, 'exit_pass', 'reject');
    await enqueue(outbox, 'feed', 'reaction');

    const { result } = await renderHook(() => useOutbox('exit_pass', outbox));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.pending).toBe(2);
    expect(result.current.entries.map((entry) => entry.kind)).toEqual(['approve', 'reject']);

    const all = await renderHook(() => useOutbox(undefined, outbox));
    await waitFor(() => expect(all.result.current.pending).toBe(3));
  });

  it('follows changes: new entries, sent entries, undone entries', async () => {
    const { outbox } = build();
    const { result } = await renderHook(() => useOutbox('exit_pass', outbox));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.pending).toBe(0);

    let id = '';
    await act(async () => {
      id = await enqueue(outbox, 'exit_pass');
    });
    await waitFor(() => expect(result.current.pending).toBe(1));

    await act(async () => {
      await outbox.cancel(id);
    });
    await waitFor(() => expect(result.current.pending).toBe(0));

    await act(async () => {
      await enqueue(outbox, 'exit_pass');
      await outbox.flush();
    });
    await waitFor(() => expect(result.current.pending).toBe(0));
    expect(result.current.entries).toEqual([]);
  });

  it('keeps refused entries in the list but out of the pending count', async () => {
    const { outbox } = build(async () => ({ status: 422, error: { code: 'validation_failed' } }));
    const { result } = await renderHook(() => useOutbox('exit_pass', outbox));
    await act(async () => {
      await enqueue(outbox, 'exit_pass');
      await outbox.flush();
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.entries[0].state).toBe('dead');
    expect(result.current.pending).toBe(0);
  });

  it('uses the registered outbox, and notices when it is registered later', async () => {
    const { outbox } = build();
    await enqueue(outbox, 'exit_pass');
    const { result } = await renderHook(() => useOutbox('exit_pass'));
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      setOutbox(outbox);
    });
    await waitFor(() => expect(result.current.pending).toBe(1));
  });

  it('shows only the signed-in person, and refreshes when that person is cleared', async () => {
    const { outbox, session } = build();
    await enqueue(outbox, 'exit_pass');
    session.user = 'TEST0002';
    await enqueue(outbox, 'exit_pass');
    const { result } = await renderHook(() => useOutbox('exit_pass', outbox));
    await waitFor(() => expect(result.current.pending).toBe(1));

    await act(async () => {
      await outbox.clear('TEST0002');
    });
    await waitFor(() => expect(result.current.pending).toBe(0));
  });

  it('stops listening when the component goes away', async () => {
    const { outbox } = build();
    const listSpy = jest.spyOn(outbox, 'list');
    const { unmount } = await renderHook(() => useOutbox('exit_pass', outbox));
    await waitFor(() => expect(listSpy).toHaveBeenCalled());
    await unmount();
    listSpy.mockClear();
    await enqueue(outbox, 'exit_pass');
    expect(listSpy).not.toHaveBeenCalled();
  });
});
