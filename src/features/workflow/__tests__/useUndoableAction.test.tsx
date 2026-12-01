import React from 'react';
import { Pressable } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { createMemoryDb, createMemoryStore, createOutbox, setOutbox, type Outbox, type OutboxEntry, type SendResult } from '@/lib/outbox';
import { createManualClock } from '@/lib/outbox/testing/clock';
import { UNDO_WINDOW_MS } from '@/ui';
import { renderWithHosts, resetAllOverlays, withHosts } from '@/ui/overlays/testing';

import { ALREADY_SENT_MESSAGE, NOT_SAVED_MESSAGE, UndoOutboxProvider, runUndoable, useUndoableAction, type UndoableRunInput } from '../useUndoableAction';

const USER = 'TEST0001';

/** Lets every pending promise step run (the outbox's database calls are all promises). */
const settle = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

function setup() {
  const clock = createManualClock();
  let counter = 0;
  const sent: OutboxEntry[] = [];
  let silent = false;
  const send = jest.fn(async (entry: OutboxEntry): Promise<SendResult> => {
    sent.push(entry);
    // A request whose answer never comes back keeps the entry in the "sending" state.
    if (silent) return new Promise<SendResult>(() => undefined);
    return { status: 200, data: {} };
  });
  const outbox = createOutbox({
    db: createMemoryDb(createMemoryStore()),
    send,
    now: clock.now,
    isOnline: () => true,
    getHandler: () => undefined,
    getUserId: () => USER,
    timers: clock.timers,
    newId: () => `entry-${++counter}`,
  });
  const neverAnswer = () => {
    silent = true;
  };
  return { clock, outbox, send, sent, neverAnswer };
}

const input = (extra: Partial<UndoableRunInput> = {}): UndoableRunInput => ({
  enqueue: { module: 'exit_pass', kind: 'approve', method: 'POST', path: '/exit-passes/1/approve', body: { note: 'ok' } },
  optimistic: jest.fn(),
  rollback: jest.fn(),
  message: 'Approved',
  ...extra,
});

describe('runUndoable', () => {
  afterEach(async () => {
    await act(async () => {
      resetAllOverlays();
    });
  });

  it('shows the result at once, queues the write for 5 seconds from now, and shows the Undo toast', async () => {
    const { outbox, clock } = setup();
    const run = input();
    await renderWithHosts(null);

    let id: string | null = null;
    await act(async () => {
      id = await runUndoable(outbox, run, clock.now);
    });

    expect(run.optimistic).toHaveBeenCalledTimes(1);
    expect(run.rollback).not.toHaveBeenCalled();
    expect(id).toBe('entry-1');
    const [entry] = await outbox.list();
    expect(entry).toMatchObject({ id: 'entry-1', module: 'exit_pass', kind: 'approve', state: 'pending', attempts: 0 });
    expect(entry.notBefore).toBe(clock.now() + UNDO_WINDOW_MS);
    expect(UNDO_WINDOW_MS).toBe(5000);
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('calls optimistic before the write is saved', async () => {
    const order: string[] = [];
    const outbox = {
      enqueue: jest.fn(async () => {
        order.push('enqueue');
        return 'e1';
      }),
      cancel: jest.fn(async () => true),
    };
    await renderWithHosts(null);
    await act(async () => {
      await runUndoable(outbox, input({ optimistic: () => order.push('optimistic') }));
    });
    expect(order).toEqual(['optimistic', 'enqueue']);
  });

  it('sends nothing for 5 seconds, then sends once with the entry id as the Idempotency-Key', async () => {
    const { outbox, clock, send, sent } = setup();
    await renderWithHosts(null);
    await act(async () => {
      await runUndoable(outbox, input(), clock.now);
    });

    clock.advance(UNDO_WINDOW_MS - 1);
    await settle();
    expect(send).not.toHaveBeenCalled();

    clock.advance(2);
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(sent[0].id).toBe('entry-1');
  });

  it('Undo cancels the entry and rolls back, and nothing is ever sent afterwards', async () => {
    const { outbox, clock, send } = setup();
    const run = input();
    await renderWithHosts(null);
    await act(async () => {
      await runUndoable(outbox, run, clock.now);
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await settle();

    expect(run.rollback).toHaveBeenCalledTimes(1);
    expect(await outbox.list()).toHaveLength(0);
    expect(await outbox.pendingCount()).toBe(0);

    // The whole window passes, and a long time after it: the server never hears of it.
    clock.advance(UNDO_WINDOW_MS * 3);
    await settle();
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
  });

  it('says it was already sent when Undo comes too late, and does not roll back', async () => {
    const { outbox, clock, sent, neverAnswer } = setup();
    neverAnswer();
    const run = input();
    await renderWithHosts(null);
    await act(async () => {
      await runUndoable(outbox, run, clock.now);
    });

    // The window ends and the write is on its way (the answer has not come back).
    clock.advance(UNDO_WINDOW_MS + 1);
    await settle();
    expect(sent).toHaveLength(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await settle();

    expect(run.rollback).not.toHaveBeenCalled();
    expect(screen.getByText(ALREADY_SENT_MESSAGE)).toBeTruthy();
  });

  it('rolls back and says so when the write cannot be saved on the phone', async () => {
    const run = input();
    const outbox = { enqueue: jest.fn(async () => Promise.reject(new Error('disk full'))), cancel: jest.fn() };
    await renderWithHosts(null);

    let id: string | null = 'unset';
    await act(async () => {
      id = await runUndoable(outbox as never, run);
    });

    expect(id).toBeNull();
    expect(run.optimistic).toHaveBeenCalledTimes(1);
    expect(run.rollback).toHaveBeenCalledTimes(1);
    expect(screen.getByText(NOT_SAVED_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('changes nothing and says so when the outbox is not set up yet', async () => {
    const run = input();
    await renderWithHosts(null);
    await act(async () => {
      expect(await runUndoable(null, run)).toBeNull();
    });
    expect(run.optimistic).not.toHaveBeenCalled();
    expect(screen.getByText(NOT_SAVED_MESSAGE)).toBeTruthy();
  });

  it('can show the toast later, with the window starting when the toast does', async () => {
    jest.useFakeTimers();
    try {
      const { outbox, clock } = setup();
      await renderWithHosts(null);
      await act(async () => {
        await runUndoable(outbox, input({ toastDelayMs: 520 }), clock.now);
      });

      const [entry] = await outbox.list();
      expect(entry.notBefore).toBe(clock.now() + 520 + UNDO_WINDOW_MS);
      expect(screen.queryByText('Approved')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(520);
      });
      expect(screen.getByText('Approved')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('removes the toast after the 5 second window', async () => {
    jest.useFakeTimers();
    try {
      const { outbox, clock } = setup();
      await renderWithHosts(null);
      await act(async () => {
        await runUndoable(outbox, input(), clock.now);
      });
      expect(screen.getByText('Approved')).toBeTruthy();
      await act(async () => {
        jest.advanceTimersByTime(UNDO_WINDOW_MS + 400);
      });
      expect(screen.queryByText('Approved')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('useUndoableAction', () => {
  afterEach(async () => {
    setOutbox(null);
    await act(async () => {
      resetAllOverlays();
    });
  });

  function Probe({ run, outbox }: { run: UndoableRunInput; outbox?: Pick<Outbox, 'enqueue' | 'cancel'> }) {
    const undoable = useUndoableAction({ outbox });
    return <Pressable accessibilityRole="button" accessibilityLabel="Approve" onPress={() => void undoable.run(run)} />;
  }

  it('uses the outbox it is given', async () => {
    const outbox = { enqueue: jest.fn(async () => 'e1'), cancel: jest.fn(async () => true) };
    const run = input();
    await renderWithHosts(<Probe run={run} outbox={outbox} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

    expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ module: 'exit_pass', kind: 'approve', notBefore: expect.any(Number) }));
    expect(run.optimistic).toHaveBeenCalled();
  });

  it('uses the outbox of an UndoOutboxProvider, then the app outbox from setOutbox', async () => {
    const provided = { enqueue: jest.fn(async () => 'p1'), cancel: jest.fn(async () => true) };
    const app = { enqueue: jest.fn(async () => 'a1'), cancel: jest.fn(async () => true) };
    setOutbox(app as unknown as Outbox);

    await renderWithHosts(
      <UndoOutboxProvider outbox={provided}>
        <Probe run={input()} />
      </UndoOutboxProvider>,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(provided.enqueue).toHaveBeenCalledTimes(1);
    expect(app.enqueue).not.toHaveBeenCalled();
  });

  it('falls back to the app outbox, looked up when run is called', async () => {
    const app = { enqueue: jest.fn(async () => 'a1'), cancel: jest.fn(async () => true) };
    await renderWithHosts(<Probe run={input()} />);
    // The shell sets the outbox up after the screen mounted.
    setOutbox(app as unknown as Outbox);

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(app.enqueue).toHaveBeenCalledTimes(1);
  });

  it('keeps Undo working after the screen that started it has gone', async () => {
    const outbox = { enqueue: jest.fn(async () => 'e1'), cancel: jest.fn(async () => true) };
    const run = input();
    const view = await renderWithHosts(<Probe run={run} outbox={outbox} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

    await view.rerender(withHosts(<></>));
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await settle();

    expect(outbox.cancel).toHaveBeenCalledWith('e1');
    expect(run.rollback).toHaveBeenCalledTimes(1);
  });
});
