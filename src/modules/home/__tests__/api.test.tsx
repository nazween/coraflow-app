/**
 * The calls of the Home module and the pure mappers of its screen: the query string of GET /home, the dismissal of the
 * sign-in prompt, how a card writes its number, which tiles are drawn and in what order, and when the Inbox counts and the
 * "Needs you" rows disagree.
 */
import React from 'react';
import { View } from 'react-native';

import { createFakeServer, noContent, ok, renderWithApp } from '@/testing';

import {
  QUICK_ACTION_LIMIT,
  cardLook,
  dismissPrompt,
  firstNameOf,
  getHome,
  getInboxCounts,
  isInstalledModule,
  layoutQuickActions,
  needsYouMismatch,
  orderAfterDrag,
  routeOf,
  selectInboxCounts,
  tileBadgeCount,
  tileLabel,
  visibleCards,
  visibleNeedsYou,
} from '../api';
import { parseHome } from '../schemas';
import type { HomeCard, HomeData, QuickActionTileData } from '../types';

import admin from './fixtures/home-admin.json';
import employee from './fixtures/home-employee.json';

const home = (): HomeData => parseHome(JSON.parse(JSON.stringify(admin)));
const card = (overrides: Partial<HomeCard> = {}): HomeCard => ({ ...home().cards.items[0], ...overrides });
const tile = (id: string, module = id, overrides: Partial<QuickActionTileData> = {}): QuickActionTileData => ({
  id,
  label: id,
  icon: 'circle-dash',
  module,
  route: `/m/${module}`,
  badge: null,
  ...overrides,
});
const everything = () => true;

describe('the calls', () => {
  async function connected() {
    const server = createFakeServer();
    await renderWithApp(<View />, { session: 'admin', server });
    return server;
  }

  it('asks for the person\'s own layout without a query string', async () => {
    const server = await connected();
    server.get('/home', ok(admin));

    const { data } = await getHome();

    expect(data.profile).toBe('admin');
    expect(server.requests('GET /home')[0].query).toEqual({});
  });

  it('asks for another layout with ?as= when "Viewing as" names one', async () => {
    const server = await connected();
    server.get('/home', ok(employee));

    await getHome('employee');

    expect(server.requests('GET /home')[0].query).toEqual({ as: 'employee' });
  });

  it('refuses an answer that is not a Home answer', async () => {
    const server = await connected();
    server.get('/home', ok({ hello: 'world' }));

    await expect(getHome()).rejects.toBeTruthy();
  });

  it('keeps the Inbox counts exactly as the server sent them, so the Inbox screen finds every field of its rows', async () => {
    const server = await connected();
    const answer = {
      counts: { 'exit_pass.pending': 2 },
      badge: 2,
      rows: [{ key: 'exit_pass.pending', title: '2 waiting', subtitle: null, icon: 'exit', module: 'exit_pass', route: '/m/exit_pass/pending', count: 2 }],
    };
    server.get('/inbox/counts', ok(answer));

    const page = await getInboxCounts();

    expect(page.data).toEqual(answer);
    expect(selectInboxCounts(page)).toEqual({ counts: { 'exit_pass.pending': 2 }, badge: 2, rows: [{ key: 'exit_pass.pending', count: 2 }] });
  });

  it('dismisses the sign-in prompt with the method in the body', async () => {
    const server = await connected();
    server.post('/me/signin-prompt/dismiss', noContent());

    await dismissPrompt('passkey');

    expect(server.requests('POST /me/signin-prompt/dismiss')[0].body).toEqual({ method: 'passkey' });
  });
});

describe('where things go', () => {
  it('hides what has no installed module, and what names none', () => {
    const only = (...ids: string[]) => (module: string) => ids.includes(module);

    expect(isInstalledModule(only('wifi'), 'wifi')).toBe(true);
    expect(isInstalledModule(only('wifi'), 'task')).toBe(false);
    expect(isInstalledModule(everything, '')).toBe(false);
  });

  it('filters rows and cards by installed module and keeps a zero', () => {
    const data = home();
    const has = (module: string) => module === 'employee' || module === 'wifi';
    const zero = card({ id: 'zero', module: 'employee', value: 0, display: '0', caption: 'nobody' });

    expect(visibleNeedsYou(data.needs_you, has).map((row) => row.key)).toEqual(['wifi.device_requests']);
    expect(visibleCards([...data.cards.items, zero], has).map((item) => item.id)).toEqual(['employees', 'zero']);
  });

  it('opens only routes the app owns', () => {
    expect(routeOf('/m/exit_pass/pending')).toBe('/m/exit_pass/pending');
    expect(routeOf('/(tabs)/inbox')).toBe('/(tabs)/inbox');
    expect(routeOf('https://example.test/m/x')).toBeNull();
    expect(routeOf('/sign-in')).toBeNull();
    expect(routeOf(null)).toBeNull();
    expect(routeOf(undefined)).toBeNull();
  });

  it('takes the first name from a full name', () => {
    expect(firstNameOf('Test Person')).toBe('Test');
    expect(firstNameOf('  Solo ')).toBe('Solo');
    expect(firstNameOf('')).toBe('');
    expect(firstNameOf(null)).toBe('');
  });
});

describe('how a card writes its number', () => {
  it('counts up a whole number and ends on the same text the server wrote', () => {
    const look = cardLook(card({ kind: 'count', value: 268, display: '268' }));

    expect(look).toEqual({ value: 268 });
  });

  it('counts up a number of 1,000 or more and ends on the server\'s text, with or without the thousands comma', () => {
    const bare = cardLook(card({ kind: 'count', value: 1234, display: '1234' }));
    expect(bare.value).toBe(1234);
    expect(bare.formatValue?.(1234)).toBe('1234');
    expect(bare.formatValue?.(617)).toBe('617');

    expect(cardLook(card({ kind: 'count', value: 1234, display: '1,234' }))).toEqual({ value: 1234 });
  });

  it('counts a percent with the percent sign as the card\'s small unit', () => {
    expect(cardLook(card({ kind: 'percent', value: 61, display: '61%' }))).toEqual({ value: 61, unit: '%' });
  });

  it('counts money with its sign and cents, and ends on the server\'s text', () => {
    const look = cardLook(card({ kind: 'money', value: 51.2, display: '$51.20' }));

    expect(look.value).toBe(51.2);
    expect(look.formatValue?.(51.2)).toBe('$51.20');
    expect(look.formatValue?.(12.345)).toBe('$12.35');
    expect(look.formatValue?.(1234.5)).toBe('$1,234.50');
  });

  it('counts a rank with its hash and has a screen reader say "number 3"', () => {
    const look = cardLook(card({ kind: 'rank', value: 3, display: '#3' }));

    expect(look.formatValue?.(3)).toBe('#3');
    expect(look.spokenValue).toBe('number 3');
  });

  it('shows a word as it is and never counts it', () => {
    expect(cardLook(card({ kind: 'text', value: 'Semifinal', display: 'Semifinal' }))).toEqual({ value: 'Semifinal' });
    expect(cardLook(card({ kind: 'text', value: 'B-214', display: 'B-214' }))).toEqual({ value: 'B-214' });
  });

  it('keeps a zero visible', () => {
    expect(cardLook(card({ kind: 'count', value: 0, display: '0' }))).toEqual({ value: 0 });
  });

  it('shows nothing for a card that failed, so the card draws its en dash', () => {
    expect(cardLook(card({ state: 'error', value: null, display: '–' }))).toEqual({});
  });

  it('shows the server\'s text when it does not match the number, instead of a number it did not write', () => {
    expect(cardLook(card({ kind: 'count', value: 5, display: 'five' }))).toEqual({ value: 'five' });
    expect(cardLook(card({ kind: 'money', value: 51.2, display: '$99.99' }))).toEqual({ value: '$99.99' });
  });

  it('falls back to the value when the display is empty, and to nothing when both are', () => {
    expect(cardLook(card({ kind: 'text', value: 'Open', display: '' }))).toEqual({ value: 'Open' });
    expect(cardLook(card({ kind: 'text', value: null, display: '' }))).toEqual({});
  });
});

describe('the quick-action tiles', () => {
  const quick = (order: string[], items: QuickActionTileData[], editable = true) => ({ order, editable, items });

  it('follows the order of GET /home, not the order of the items', () => {
    const items = [tile('c'), tile('a'), tile('b')];

    const layout = layoutQuickActions(quick(['a', 'b', 'c'], items), everything);

    expect(layout.shown.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(layout.rest).toEqual([]);
  });

  it('draws a tile the order does not name after the ones it names, and skips an id it has no tile for', () => {
    const items = [tile('x'), tile('a')];

    const layout = layoutQuickActions(quick(['ghost', 'a'], items), everything);

    expect(layout.shown.map((item) => item.id)).toEqual(['a', 'x']);
    expect(layout.rest).toEqual(['ghost']);
  });

  it('draws the first eight, in two rows of four, and keeps the rest of the order for a reorder', () => {
    const ids = Array.from({ length: 11 }, (_, index) => `t${index}`);

    const layout = layoutQuickActions(quick(ids, ids.map((id) => tile(id))), everything);

    expect(QUICK_ACTION_LIMIT).toBe(8);
    expect(layout.shown.map((item) => item.id)).toEqual(ids.slice(0, 8));
    expect(layout.rest).toEqual(ids.slice(8));
  });

  it('hides a tile whose module is not installed before it counts the eight', () => {
    const ids = Array.from({ length: 10 }, (_, index) => `t${index}`);
    const has = (module: string) => module !== 't1';

    const layout = layoutQuickActions(quick(ids, ids.map((id) => tile(id))), has);

    expect(layout.shown.map((item) => item.id)).toEqual(['t0', 't2', 't3', 't4', 't5', 't6', 't7', 't8']);
    expect(layout.rest).toEqual(['t1', 't9']);
  });

  it('ignores a repeated id', () => {
    const layout = layoutQuickActions(quick(['a', 'a', 'b'], [tile('a'), tile('a'), tile('b')]), everything);

    expect(layout.shown.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('sends the whole order back after a drag: the dragged tiles first, then what was not drawn', () => {
    expect(orderAfterDrag(['b', 'a'], ['z', 'y'])).toEqual(['b', 'a', 'z', 'y']);
    expect(orderAfterDrag(['b', 'a', 'b'], ['a', 'z'])).toEqual(['b', 'a', 'z']);
  });

  it('draws a count on the tile and speaks an amount with its name', () => {
    expect(tileBadgeCount({ kind: 'count', display: '14' })).toBe(14);
    expect(tileBadgeCount({ kind: 'count', display: '1,204' })).toBe(1204);
    expect(tileBadgeCount({ kind: 'money', display: '$412.50' })).toBeUndefined();
    expect(tileBadgeCount({ kind: 'rank', display: '#3 of 142' })).toBeUndefined();
    expect(tileBadgeCount({ kind: 'count', display: 'many' })).toBeUndefined();
    expect(tileBadgeCount(null)).toBeUndefined();

    expect(tileLabel(tile('service_charge', 'service_charge', { label: 'Service Charge', badge: { kind: 'money', display: '$412.50' } }))).toBe(
      'Service Charge, $412.50',
    );
    expect(tileLabel(tile('wifi', 'wifi', { label: 'WiFi code' }))).toBe('WiFi code');
  });
});

describe('when the counts and the rows disagree', () => {
  const counts = (values: Record<string, number>, rows: { key: string; count: number }[] = []) => ({ counts: values, badge: 0, rows });

  it('agrees when every row has the count it was written with', () => {
    expect(needsYouMismatch(home(), counts({ 'exit_pass.pending': 14, 'wifi.device_requests': 3 }))).toBeNull();
  });

  it('disagrees when a row\'s number differs from the count under its key', () => {
    expect(needsYouMismatch(home(), counts({ 'exit_pass.pending': 13, 'wifi.device_requests': 3 }))).toBe('exit_pass.pending:14>13');
  });

  it('disagrees when the count has dropped to zero while a row still says 14', () => {
    expect(needsYouMismatch(home(), counts({ 'exit_pass.pending': 0 }))).toBe('exit_pass.pending:14>0');
  });

  it('cannot tell when the counts do not name the key', () => {
    expect(needsYouMismatch(home(), counts({ 'notification.unread': 4 }))).toBeNull();
  });

  it('disagrees when something new waits that no row shows', () => {
    const data = home();
    data.needs_you = [];

    expect(needsYouMismatch(data, counts({ 'exit_pass.pending': 2 }, [{ key: 'exit_pass.pending', count: 2 }]))).toBe('exit_pass.pending:new>2');
  });

  it('does not ask for rows while previewing another layout, whose rows are filtered', () => {
    const data = home();
    data.needs_you = [];
    data.previewing = true;

    expect(needsYouMismatch(data, counts({ 'wifi.device_requests': 2 }, [{ key: 'wifi.device_requests', count: 2 }]))).toBeNull();
  });

  it('names the same difference the same way, so it is acted on once', () => {
    const first = needsYouMismatch(home(), counts({ 'exit_pass.pending': 9, 'wifi.device_requests': 1 }));
    const second = needsYouMismatch(home(), counts({ 'wifi.device_requests': 1, 'exit_pass.pending': 9 }));

    expect(first).toBe(second);
    expect(first).toBe('exit_pass.pending:14>9|wifi.device_requests:3>1');
  });
});
