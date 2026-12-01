import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { resetNetMonitor } from '@/lib/net';
import { setSystemReduceMotion } from '@/ui/primitives/testing';
import { createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { ActivitiesScreen } from '../screens/ActivitiesScreen';
import { resetSlots } from '../slots';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, allDay, installActivityRoutes, timed } from '../testing/fixtures';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
  // A test renderer has no native views and no screen: give any view a handle and the grid a place, as the datetime tests do.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  // The grid is 350 pt wide (50 pt a day, 44 pt a row), 100 pt from the left and 200 pt from the top: Monday 26 October is the
  // first cell, so Wednesday 25 November (row 5, third column) is around x 225, y 398.
  jest
    .spyOn(View.prototype as unknown as { measureInWindow: () => void }, 'measureInWindow')
    .mockImplementation(((callback: (x: number, y: number, width: number, height: number) => void) => callback(100, 200, 350, 264)) as never);
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const manifests = [manifest];
const moves = (server: FakeServer) => server.requests('POST /activities/:id/move');

/** Wednesday 25 November, Thursday 26 November and the first of December, in the grid placed above. */
const WED_25 = [225, 398] as const;
const THU_26 = [275, 398] as const;
const OUTSIDE = [20, 20] as const;

type Handlers = {
  onStart: (event: object) => void;
  onUpdate: (event: object) => void;
  onFinalize: (event: object, success: boolean) => void;
};
const handlers = (id: number) => (getByGestureTestId(`activity-drag-${id}`) as unknown as { handlers: Handlers }).handlers;

/** Holds the row (it lifts), moves the finger over each point in turn, and lets go at the last one (or has the touch taken away). */
async function drag(id: number, points: readonly (readonly [number, number])[], { success = true }: { success?: boolean } = {}) {
  const h = handlers(id);
  const [startX, startY] = [120, 560];
  await act(async () => {
    h.onStart({ absoluteX: startX, absoluteY: startY });
  });
  for (const [x, y] of points) {
    await act(async () => {
      h.onUpdate({ absoluteX: x, absoluteY: y });
    });
  }
  const [lastX, lastY] = points[points.length - 1] ?? [startX, startY];
  await act(async () => {
    h.onFinalize({ absoluteX: lastX, absoluteY: lastY }, success);
  });
}

async function open(server: FakeServer) {
  return renderWithApp(<ActivitiesScreen />, { session: 'hod', caps: MANAGE_CAPS, server, manifests });
}

const circle = (ymd: string) => StyleSheet.flatten(screen.getByTestId(`month-grid-circle-${ymd}`).props.style);

describe('moving by dragging a row onto a day', () => {
  it('lifts the row, rings the day under the finger, and on a drop sends the new day with the same times', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:30', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');

    const h = handlers(101);
    await act(async () => {
      h.onStart({ absoluteX: 120, absoluteY: 560 });
    });
    // Lifting plays a light haptic, and the card that follows the finger carries the title.
    await waitFor(() => expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light));
    expect(screen.getByTestId('activity-drag-card', { includeHiddenElements: true })).toHaveTextContent('Test Yoga');

    // Over Wednesday 25 November: that day gets the dashed ring, with a selection haptic.
    (Haptics.selectionAsync as jest.Mock).mockClear();
    await act(async () => {
      h.onUpdate({ absoluteX: WED_25[0], absoluteY: WED_25[1] });
    });
    await waitFor(() => expect(circle('2026-11-25').borderStyle).toBe('dashed'));
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    // Along to Thursday: the ring moves, and each new day ticks once (a move within the same day does not).
    await act(async () => {
      h.onUpdate({ absoluteX: THU_26[0] - 10, absoluteY: THU_26[1] });
    });
    await act(async () => {
      h.onUpdate({ absoluteX: THU_26[0], absoluteY: THU_26[1] });
    });
    await waitFor(() => expect(circle('2026-11-26').borderStyle).toBe('dashed'));
    expect(circle('2026-11-25').borderStyle).not.toBe('dashed');
    expect((Haptics.selectionAsync as jest.Mock).mock.calls.length).toBeLessThanOrEqual(3);

    // Back to Wednesday and let go: a medium haptic, and the move is sent.
    await act(async () => {
      h.onUpdate({ absoluteX: WED_25[0], absoluteY: WED_25[1] });
    });
    await act(async () => {
      h.onFinalize({ absoluteX: WED_25[0], absoluteY: WED_25[1] }, true);
    });
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Medium);

    await waitFor(() => expect(server.applied('POST /activities/:id/move')).toHaveLength(1));
    const [sent] = moves(server);
    expect(sent.path).toBe('/activities/101/move');
    expect(sent.body).toEqual({ start: '2026-11-25T16:00:00+05:00', end: '2026-11-25T17:30:00+05:00', all_day: false });
    expect(sent.idempotencyKey).toBeTruthy();

    // The ring is gone, and the day it landed on is chosen, with the row under it.
    expect(circle('2026-11-25').borderStyle).not.toBe('dashed');
    expect(await screen.findByText('Wed 25 Nov')).toBeTruthy();
    expect(screen.getByTestId('activity-row-101')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-11-25')).toBeTruthy();
    expect(screen.queryByTestId('month-grid-dots-2026-11-22')).toBeNull();
  });

  it('keeps the number of days of an all-day activity, and sends the last day inclusive', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(1, '2026-11-22', '2026-11-23', { title: 'Test Camp' })]);
    await open(server);
    await screen.findByText('Test Camp');
    await drag(101, [WED_25]);
    await waitFor(() => expect(server.applied('POST /activities/:id/move')).toHaveLength(1));
    expect(moves(server)[0].body).toEqual({ start: '2026-11-25T00:00:00+05:00', end: '2026-11-26T00:00:00+05:00', all_day: true });
    expect(await screen.findByTestId('month-grid-dots-2026-11-26')).toBeTruthy();
  });

  it('sends nothing when the finger is lifted outside the grid, or the touch is taken away', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');

    await drag(101, [WED_25, OUTSIDE]);
    await drag(101, [WED_25], { success: false });
    await act(async () => {});
    expect(moves(server)).toHaveLength(0);
    expect(circle('2026-11-25').borderStyle).not.toBe('dashed');
    // The row is where it was.
    expect(screen.getByText('Test Yoga')).toBeTruthy();
  });

  it('sends nothing when the row is dropped on its own day', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');
    // Sunday 22 November: row 4, last column.
    await drag(101, [[425, 354]]);
    await act(async () => {});
    expect(moves(server)).toHaveLength(0);
  });

  it('puts the row back and says why when the server refuses the move', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    server.failNext(forbidden("You don't have access to this."), { match: 'POST /activities/:id/move' });
    await open(server);
    await screen.findByText('Test Yoga');

    await drag(101, [WED_25]);
    // At once the row is on the new day.
    expect(await screen.findByText('Wed 25 Nov')).toBeTruthy();
    // Then the server says no: the toast has its sentence, and the row is back on Sunday, which is chosen again by hand.
    expect(await screen.findByText("You don't have access to this.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy());
    expect(screen.queryByTestId('month-grid-dots-2026-11-25')).toBeNull();
    await fireEvent.press(screen.getByTestId('month-grid-day-2026-11-22'));
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
    expect(server.applied('POST /activities/:id/move')).toHaveLength(0);
  });

  it('works with no connection: the row moves at once, waits in the outbox, and is sent once when the phone is back online', async () => {
    const server = createFakeServer();
    const state = installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    const app = await open(server);
    await screen.findByText('Test Yoga');
    await app.setOnline(false);

    await drag(101, [WED_25]);
    expect(await screen.findByText('Wed 25 Nov')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-11-25')).toBeTruthy();
    expect(moves(server)).toHaveLength(0);
    await waitFor(async () => expect(await app.outbox().pendingCount()).toBe(1));

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /activities/:id/move')).toHaveLength(1));
    expect(state.activities[0].start_at).toBe('2026-11-25T16:00:00+05:00');
  });
});

describe('moving with "Move to..."', () => {
  async function openSheet(id: number) {
    await fireEvent(await screen.findByTestId(`activity-row-${id}`), 'accessibilityAction', { nativeEvent: { actionName: 'move' } });
    return screen.findByTestId('activity-move-form');
  }

  async function pickMoment(boxTestId: string, ymd: string) {
    await fireEvent.press(screen.getByTestId(boxTestId));
    await fireEvent.press(await screen.findByTestId(`month-grid-day-${ymd}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  }

  it('offers a date and time field for a timed activity, keeps its length, and moves it', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:30', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');

    await openSheet(101);
    expect(screen.getByText('Move activity')).toBeTruthy();
    expect(screen.getByText('The activity keeps its length', { exact: false })).toBeTruthy();
    // Nothing has changed yet, so "Move" is off.
    expect(screen.getByRole('button', { name: 'Move' }).props.accessibilityState).toMatchObject({ disabled: true });

    await pickMoment('activity-move-start-box', '2026-11-27');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move' }).props.accessibilityState).not.toMatchObject({ disabled: true }));
    await fireEvent.press(screen.getByRole('button', { name: 'Move' }));

    await waitFor(() => expect(server.applied('POST /activities/:id/move')).toHaveLength(1));
    expect(moves(server)[0].body).toEqual({ start: '2026-11-27T16:00:00+05:00', end: '2026-11-27T17:30:00+05:00', all_day: false });
    // The sheet has closed and the day it went to is chosen.
    await waitFor(() => expect(screen.queryByTestId('activity-move-form')).toBeNull());
    expect(await screen.findByText('Fri 27 Nov')).toBeTruthy();
  });

  it('offers a date field for an all-day activity', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [allDay(1, '2026-11-22', '2026-11-23', { title: 'Test Camp' })]);
    await open(server);
    await screen.findByText('Test Camp');

    await openSheet(101);
    expect(screen.getByRole('button', { name: /^New first day/ })).toBeTruthy();
    await pickMoment('activity-move-day-box', '2026-11-28');
    await fireEvent.press(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(server.applied('POST /activities/:id/move')).toHaveLength(1));
    expect(moves(server)[0].body).toEqual({ start: '2026-11-28T00:00:00+05:00', end: '2026-11-29T00:00:00+05:00', all_day: true });
  });

  it('closes without sending anything when the person changes their mind', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    await screen.findByText('Test Yoga');
    await openSheet(101);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('activity-move-form')).toBeNull());
    expect(moves(server)).toHaveLength(0);
  });
});

describe('under Reduce Motion', () => {
  afterEach(() => setSystemReduceMotion(false));

  it('keeps the drag on when motion is not reduced, and a long press does nothing by itself', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    const row = await screen.findByTestId('activity-row-101');
    expect(getByGestureTestId('activity-drag-101').config.enabled).toBe(true);
    expect(row.props.onLongPress).toBeUndefined();
  });

  it('does not let the row travel: a long press opens "Move to..." instead', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    await open(server);
    const row = await screen.findByTestId('activity-row-101');
    await waitFor(() => expect(getByGestureTestId('activity-drag-101').config.enabled).toBe(false));

    await fireEvent(row, 'longPress');
    expect(await screen.findByTestId('activity-move-form')).toBeTruthy();
    // The row still has the action for a screen reader.
    expect(row.props.accessibilityActions).toEqual([{ name: 'move', label: 'Move to...' }]);
  });
});
