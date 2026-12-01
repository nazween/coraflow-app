/**
 * The kit used the way a Wave B module uses it: a detail screen with an approve bar and a reject sheet, a list row that folds
 * away, and the 5-second Undo going through a real outbox. It pins the review notes the kit exists for: the list is usable as
 * soon as the optimistic change is applied (M1), a toast never covers an open sheet (M8), and nothing reaches the server
 * after Undo.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, type View } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { createMemoryDb, createMemoryStore, createOutbox, type OutboxEntry, type SendResult } from '@/lib/outbox';
import { createManualClock } from '@/lib/outbox/testing/clock';
import { Row, UNDO_WINDOW_MS, toast } from '@/ui';
import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { setHapticsEnabled } from '@/ui/theme';

import { ApprovalRoute } from '../ApprovalRoute';
import { ApproveBar, SETTLE_MS } from '../ApproveBar';
import { COLLAPSE_HEIGHT_MS, CollapsingItem } from '../CollapsingItem';
import { ModalDetail } from '../ModalDetail';
import { PersonHeader } from '../PersonHeader';
import { RejectSheet } from '../RejectSheet';
import { useUndoableAction } from '../useUndoableAction';
import type { Person, Step } from '../types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const ALEX: Person = { id: 1, staff_id: 'TEST0001', name: 'Alex Example', department: 'Front Office', position: 'Guest Relations' };
const ROUTE: Step[] = [
  { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example' },
  { key: 'hod', label: 'Head of department', state: 'now' },
];

function setup() {
  const clock = createManualClock();
  const sent: OutboxEntry[] = [];
  const send = jest.fn(async (entry: OutboxEntry): Promise<SendResult> => {
    sent.push(entry);
    return { status: 200, data: {} };
  });
  let counter = 0;
  const outbox = createOutbox({
    db: createMemoryDb(createMemoryStore()),
    send,
    now: clock.now,
    isOnline: () => true,
    getHandler: () => undefined,
    getUserId: () => 'TEST0009',
    timers: clock.timers,
    newId: () => `entry-${++counter}`,
  });
  return { clock, outbox, send, sent };
}

type Env = ReturnType<typeof setup>;

/** The ref the screen gives its Reject button, kept so a test can tell that button's native handle from the others. */
const shown: { rejectRef: React.RefObject<View | null> | null } = { rejectRef: null };
const REJECT_HANDLE = 42;

/** A list row and its detail, as an exit-pass module draws them. `closed` is what `onSettled` does: close the detail. */
function PassScreen({ env }: { env: Env }) {
  const undoable = useUndoableAction({ outbox: env.outbox, now: env.clock.now });
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [open, setOpen] = useState(true);
  const [rejecting, setRejecting] = useState(false);
  // The Reject button opens the sheet, so the sheet gives screen reader focus back to it when it closes.
  const rejectButtonRef = useRef<View>(null);
  useEffect(() => {
    shown.rejectRef = rejectButtonRef;
  });

  const approve = () =>
    undoable.run({
      enqueue: { module: 'exit_pass', kind: 'approve', method: 'POST', path: '/exit-passes/1/approve' },
      optimistic: () => setStatus('approved'),
      rollback: () => setStatus('pending'),
      message: 'Approved',
    });

  return (
    <>
      <CollapsingItem collapsed={status !== 'pending'}>
        <Row title="Alex Example" subtitle="Out Tue 14:00, back Wed 18:00" onPress={() => setOpen(true)} />
      </CollapsingItem>
      <Row title={`Status: ${status}`} />
      {open ? (
        <ModalDetail
          title="Exit pass"
          onClose={() => setOpen(false)}
          animateIn={false}
          footer={
            <ApproveBar
              rejectRef={rejectButtonRef}
              onApprove={approve}
              onReject={() => setRejecting(true)}
              onSettled={() => setOpen(false)}
            />
          }
        >
          <PersonHeader person={ALEX} />
          <ApprovalRoute steps={ROUTE} />
        </ModalDetail>
      ) : null}
      <RejectSheet
        visible={rejecting}
        onClose={() => setRejecting(false)}
        opener={rejectButtonRef}
        reasons={['Short-staffed', 'Other']}
        title="Reject this exit pass?"
        confirmLabel="Reject exit pass"
        onSubmit={({ reason }) => {
          setRejecting(false);
          void undoable.run({
            enqueue: { module: 'exit_pass', kind: 'reject', method: 'POST', path: '/exit-passes/1/reject', body: { reason } },
            optimistic: () => setStatus('rejected'),
            rollback: () => setStatus('pending'),
            message: 'Rejected',
          });
        }}
      />
    </>
  );
}

// Fake timers are on, so a timer-based wait would never end: let the promises run inside an async act instead.
const settle = () =>
  act(async () => {
    jest.advanceTimersByTime(1);
  });

const HIDDEN = { includeHiddenElements: true } as const;
const rowHeight = () => getAnimatedStyle(screen.getByTestId('collapsing-item', HIDDEN)).height;

beforeEach(() => {
  jest.useFakeTimers();
  jest
    .spyOn(rendererProxy, 'findNodeHandle')
    .mockImplementation((node: unknown) => (node && node === shown.rejectRef?.current ? REJECT_HANDLE : node ? 7 : null));
  setHapticsEnabled(true);
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function measureRow() {
  await fireEvent(screen.getByTestId('collapsing-item-content', HIDDEN), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 84 } } });
  await advance(16);
}

describe('approve and Undo', () => {
  it('applies the change at once, shows the toast, and sends nothing when Undo is pressed', async () => {
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    await measureRow();
    expect(screen.getByText('Status: pending', HIDDEN)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    await settle();

    // The list is usable as soon as the optimistic change is applied: the row is already leaving, with the check still playing.
    expect(screen.getByText('Status: approved', HIDDEN)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    expect(await env.outbox.pendingCount()).toBe(1);

    await advance(COLLAPSE_HEIGHT_MS + 20);
    expect(rowHeight()).toBe(0);

    // The detail closes when the check has been drawn and held.
    await advance(SETTLE_MS);
    expect(screen.queryByTestId('modal-detail')).toBeNull();

    // Undo: the row comes back in place and the server never hears of it.
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(screen.getByText('Status: pending', HIDDEN)).toBeTruthy();
    await advance(COLLAPSE_HEIGHT_MS + 20);
    expect(rowHeight()).toBe(84);
    expect(await env.outbox.list()).toHaveLength(0);

    env.clock.advance(UNDO_WINDOW_MS * 3);
    await settle();
    expect(env.send).not.toHaveBeenCalled();
  });

  it('sends the approve once, 5 seconds later, when Undo is not pressed', async () => {
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    await settle();

    env.clock.advance(UNDO_WINDOW_MS - 10);
    await settle();
    expect(env.send).not.toHaveBeenCalled();

    env.clock.advance(20);
    await settle();
    expect(env.send).toHaveBeenCalledTimes(1);
    expect(env.sent[0]).toMatchObject({ id: 'entry-1', module: 'exit_pass', kind: 'approve', path: '/exit-passes/1/approve' });
  });

  it('does not let a second tap on Approve queue a second write', async () => {
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Approved' }));
    await settle();
    expect(await env.outbox.pendingCount()).toBe(1);
  });
});

describe('reject and Undo', () => {
  it('needs a reason, queues the reject with the reason, and Undo takes it back', async () => {
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await settle();

    expect(screen.getByRole('button', { name: 'Reject exit pass' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'Short-staffed' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reject exit pass' }));
    await settle();

    expect(screen.getByText('Status: rejected', HIDDEN)).toBeTruthy();
    const [entry] = await env.outbox.list();
    expect(entry).toMatchObject({ kind: 'reject', body: { reason: 'Short-staffed' } });
    expect(screen.getByText('Rejected')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(screen.getByText('Status: pending', HIDDEN)).toBeTruthy();
    env.clock.advance(UNDO_WINDOW_MS * 2);
    await settle();
    expect(env.send).not.toHaveBeenCalled();
  });

  it('gives screen reader focus back to the Reject button when the sheet closes', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await advance(400);
    expect(shown.rejectRef?.current).toBeTruthy();
    focus.mockClear();

    await fireEvent.press(screen.getByRole('radio', { name: 'Short-staffed' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reject exit pass' }));
    await advance(1000);
    expect(screen.queryByText('Reject this exit pass?')).toBeNull();
    expect(focus).toHaveBeenCalled();
    expect(focus).toHaveBeenLastCalledWith(REJECT_HANDLE);
  });

  it('never leaves a toast over the open reject sheet (review M8)', async () => {
    const env = setup();
    await renderWithHosts(<PassScreen env={env} />);
    // A toast from an earlier action is still up when the person opens the sheet.
    await act(async () => {
      toast({ message: 'Approved earlier', action: { label: 'Undo', onPress: jest.fn() } });
    });
    expect(screen.getByText('Approved earlier')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await advance(400);
    expect(screen.getByText('Reject this exit pass?')).toBeTruthy();
    expect(screen.queryByText('Approved earlier')).toBeNull();
  });
});
