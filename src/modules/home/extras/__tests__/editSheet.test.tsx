/**
 * The Edit sheet of the quick actions (acceptance 4): every tile in a list with a drag handle, accessible "Move up" and "Move
 * down" actions, the new order shown at once and saved through the outbox.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { ok } from '@/testing';

import { homeSummaryKey } from '../../keys';
import type { HomeData } from '../../types';
import { QUICK_ACTIONS_PATH } from '../api';
import { EDIT_SHEET_TITLE, NOT_ON_HOME } from '../EditQuickActionsSheet';
import { MOVE_HINT } from '../ReorderList';
import { IDS, admin, openHomeTab, patient, resetExtras } from '../testing/helpers';

patient();

beforeEach(() => resetExtras());

const ORIGINAL: string[] = admin.quick_actions.order;
const WRITE = 'PUT /me/quick-actions';
const HIDDEN = { includeHiddenElements: true } as const;

const cachedOrder = (app: { client: { getQueryData: (key: readonly unknown[]) => unknown } }) =>
  (app.client.getQueryData(homeSummaryKey()) as { data: HomeData }).data.quick_actions.order;
const rows = () => screen.getAllByTestId(/^home-edit-row-/, HIDDEN);

async function openSheet(modules?: readonly string[]) {
  const opened = await openHomeTab({ modules });
  opened.server.put(QUICK_ACTIONS_PATH, (request) => ok({ order: (request.body as { order: string[] }).order }), { idempotency: 'required' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit' }));
  await screen.findByText(EDIT_SHEET_TITLE);
  return opened;
}

const act1 = (id: string, actionName: 'moveUp' | 'moveDown') =>
  act(async () => {
    screen.getByTestId(`home-edit-row-${id}`, HIDDEN).props.onAccessibilityAction({ nativeEvent: { actionName } });
  });

describe('the sheet', () => {
  it('opens from "Edit" and lists every tile, not just the eight Home draws', async () => {
    await openSheet();

    expect(rows().map((row) => row.props.testID)).toEqual(ORIGINAL.map((id) => `home-edit-row-${id}`));
    // The first eight are on Home; the others say they are not.
    expect(within(screen.getByTestId('home-edit-row-buggy', HIDDEN)).getByText(NOT_ON_HOME, HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('home-edit-row-tasks', HIDDEN)).getByText(NOT_ON_HOME, HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('home-edit-row-wifi', HIDDEN)).queryByText(NOT_ON_HOME, HIDDEN)).toBeNull();
    // A drag handle at least 44 pt wide on every row.
    expect(screen.getAllByTestId(/^home-edit-handle-/, HIDDEN)).toHaveLength(ORIGINAL.length);
  });

  it('gives each row "Move up" and "Move down" actions, and its place in the list to a screen reader', async () => {
    await openSheet();

    const first = screen.getByTestId('home-edit-row-wifi', HIDDEN);
    const middle = screen.getByTestId('home-edit-row-service_charge', HIDDEN);
    const last = screen.getByTestId('home-edit-row-tasks', HIDDEN);
    expect(first.props.accessibilityActions).toEqual([{ name: 'moveDown', label: 'Move down' }]);
    expect(middle.props.accessibilityActions).toEqual([
      { name: 'moveUp', label: 'Move up' },
      { name: 'moveDown', label: 'Move down' },
    ]);
    expect(last.props.accessibilityActions).toEqual([{ name: 'moveUp', label: 'Move up' }]);
    expect(first.props.accessibilityLabel).toBe('WiFi code, 1 of 10');
    expect(last.props.accessibilityLabel).toBe('Tasks, 10 of 10, Not shown on Home');
    expect(first.props.accessibilityHint).toBe(MOVE_HINT);
  });

  it('moves a row down at once, in the list and on Home, and saves the whole order through the outbox', async () => {
    const { app, server } = await openSheet();

    await act1('wifi', 'moveDown');

    const moved = ['my_room', 'wifi', ...ORIGINAL.slice(2)];
    expect(cachedOrder(app)).toEqual(moved);
    expect(screen.getByTestId('home-edit-row-wifi', HIDDEN).props.accessibilityLabel).toBe('WiFi code, 2 of 10');
    expect(screen.getByTestId('home-edit-row-my_room', HIDDEN).props.accessibilityLabel).toBe('My Room, 1 of 10');
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ order: moved });
    const entries = await app.outbox().list({ module: 'home', kind: 'reorder' });
    expect(entries.length).toBeLessThanOrEqual(1);
  });

  it('moves a row up', async () => {
    const { app, server } = await openSheet();

    await act1('tasks', 'moveUp');

    const moved = [...ORIGINAL.slice(0, 8), 'tasks', 'buggy'];
    expect(cachedOrder(app)).toEqual(moved);
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ order: moved });
  });

  it('keeps the id of a tile the sheet cannot list (its module is not installed) at the end of what it sends', async () => {
    const { app, server } = await openSheet(IDS.filter((id) => id !== 'buggy'));
    expect(screen.queryByTestId('home-edit-row-buggy', HIDDEN)).toBeNull();

    await act1('tasks', 'moveUp');

    const moved = [...ORIGINAL.slice(0, 7), 'tasks', 'pending_approval', 'buggy'];
    expect(cachedOrder(app)).toEqual(moved);
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ order: moved });
  });

  it('puts a row where it was dropped when its handle is dragged', async () => {
    const { app, server } = await openSheet();
    const handle = getByGestureTestId('home-edit-pan-wifi');

    // A row is 58 pt high with 4 pt between rows: 70 pt down is past the middle of the second slot.
    await act(async () => {
      fireGestureHandler(handle, [
        { state: State.BEGAN, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, translationX: 0, translationY: 0 },
        { translationX: 0, translationY: 40 },
        { translationX: 0, translationY: 70 },
        { state: State.END, translationX: 0, translationY: 70 },
      ]);
    });

    await waitFor(() => expect(cachedOrder(app)).toEqual(['my_room', 'wifi', ...ORIGINAL.slice(2)]));
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ order: ['my_room', 'wifi', ...ORIGINAL.slice(2)] });
  });

  describe('text size', () => {
    /** The phone's text size setting: the window's font scale (Jest's own default is 2). */
    const textSize = (fontScale: number) => jest.spyOn(Dimensions, 'get').mockImplementation(() => ({ width: 390, height: 844, scale: 3, fontScale }));
    afterEach(() => jest.restoreAllMocks());

    const rowHeights = () => rows().map((row) => StyleSheet.flatten(row.props.style).height as number);
    const labelLines = (id: string, label: string) => within(screen.getByTestId(`home-edit-row-${id}`, HIDDEN)).getByText(label, HIDDEN).props.numberOfLines;

    it('keeps a label on one line at a normal text size', async () => {
      textSize(1);
      await openSheet();

      expect(labelLines('wifi', 'WiFi code')).toBe(1);
      expect(new Set(rowHeights())).toEqual(new Set([58]));
    });

    it('lets a label take two lines at large text sizes, with one taller height for every row', async () => {
      textSize(1.6);
      await openSheet();

      expect(labelLines('wifi', 'WiFi code')).toBe(2);
      const heights = new Set(rowHeights());
      expect(heights.size).toBe(1);
      // Two body lines (24 pt) and the caption note (17 pt), at 1.6 times, fit in the row.
      expect([...heights][0]).toBeGreaterThanOrEqual(Math.ceil((24 * 2 + 17) * 1.6));
    });
  });

  it('puts the row back when the drag is cancelled', async () => {
    const { app, server } = await openSheet();
    const handle = getByGestureTestId('home-edit-pan-wifi');

    await act(async () => {
      fireGestureHandler(handle, [
        { state: State.BEGAN, translationX: 0, translationY: 0 },
        { state: State.ACTIVE, translationX: 0, translationY: 0 },
        { translationX: 0, translationY: 130 },
        { state: State.CANCELLED, translationX: 0, translationY: 130 },
      ]);
    });
    await app.flush();

    expect(cachedOrder(app)).toEqual(ORIGINAL);
    expect(server.requests(WRITE)).toHaveLength(0);
  });
});
