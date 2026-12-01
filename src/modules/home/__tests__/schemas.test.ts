/**
 * The Home schemas against the JSON of wave A plan 3.1 (one fixture per layout), and the rule of "make it safe, do not
 * fail" for what the server may send that the app has not seen.
 */
import { FALLBACK_ICON, homeSchema, parseHome, parseHomeCard, parseInboxCounts } from '../schemas';

import admin from './fixtures/home-admin.json';
import employee from './fixtures/home-employee.json';
import hod from './fixtures/home-hod.json';
import security from './fixtures/home-security.json';

type Loose = Record<string, any>;

const clone = (value: unknown): Loose => JSON.parse(JSON.stringify(value)) as Loose;

describe('the layouts of wave A plan 3.1', () => {
  it('parses the admin answer whole', () => {
    const home = parseHome(admin);

    expect(home.profile).toBe('admin');
    expect(home.profile_options).toEqual(['admin', 'hod', 'employee', 'security']);
    expect(home.previewing).toBe(false);
    expect(home.as_of).toBe('2026-11-22T09:41:00+05:00');
    expect(home.greeting).toEqual({ first_name: 'Test', date: '2026-11-22', line: 'Admin · Resort-wide', line_icon: 'shield' });
    expect(home.can_approve).toBe(true);
    expect(home.needs_you.map((row) => [row.key, row.count, row.module, row.route])).toEqual([
      ['exit_pass.pending', 14, 'exit_pass', '/m/exit_pass/pending'],
      ['wifi.device_requests', 3, 'wifi', '/m/wifi'],
    ]);
    expect(home.needs_you[1].subtitle).toBeNull();
    expect(home.cards.title).toBe('Resort today');
    expect(home.cards.items.map((card) => card.id)).toEqual(['employees', 'my_tasks', 'city_ledger', 'reviews']);
    expect(home.proposed.items.map((card) => [card.id, card.proposed, card.tone])).toEqual([
      ['housekeeping', true, 'default'],
      ['ledger_alerts', true, 'warn'],
    ]);
    expect(home.shortcuts.map((shortcut) => shortcut.id)).toEqual(['security_check', 'todays_departures']);
    expect(home.quick_actions.editable).toBe(true);
    expect(home.quick_actions.order[0]).toBe('wifi');
    expect(home.quick_actions.items).toHaveLength(10);
    expect(home.room_captain).toBeNull();
    expect(home.highlights.review).toMatchObject({ source: 'tripadvisor', rating: 5 });
  });

  it('keeps the money and percent cards as the server wrote them', () => {
    const home = parseHome(admin);
    const ledger = home.cards.items.find((card) => card.id === 'city_ledger');
    const housekeeping = home.proposed.items.find((card) => card.id === 'housekeeping');

    expect(ledger).toMatchObject({ kind: 'money', value: 51.2, display: '$51.20', state: 'ok', progress: null });
    expect(housekeeping).toMatchObject({ kind: 'percent', value: 61, display: '61%', progress: 0.61 });
  });

  it('parses the hod, employee and security answers', () => {
    expect(parseHome(hod).cards.items.map((card) => card.id)).toEqual([
      'team',
      'my_tasks',
      'activities',
      'city_ledger',
      'service_charge',
      'reviews',
    ]);
    expect(parseHome(hod).profile_options).toEqual([]);

    const employeeHome = parseHome(employee);
    expect(employeeHome.can_approve).toBe(false);
    expect(employeeHome.needs_you).toEqual([]);
    expect(employeeHome.room_captain).toEqual({
      room_number: 'B-214',
      block: 'B',
      week: { from: '2026-11-16', to: '2026-11-22' },
      mates: [
        { name: 'Test Captain', is_you: false, is_captain: true },
        { name: 'Testo Employee', is_you: true, is_captain: false },
        { name: 'Test Mate', is_you: false, is_captain: false },
      ],
      module: 'my_room',
      route: '/m/my_room',
    });

    const securityHome = parseHome(security);
    expect(securityHome.needs_you[0]).toMatchObject({ key: 'exit_pass.departures_today', count: 9 });
    expect(securityHome.proposed.items.map((card) => card.id)).toEqual(['departures']);
  });

  it('does not keep the staff ID the server sends with the post author', () => {
    const post = parseHome(admin).highlights.post;

    expect(post?.author).toEqual({ name: 'Test Author', avatar_url: null });
    expect(JSON.stringify(post)).not.toContain('TEST0101');
  });
});

describe('what the server may send that the app has not seen', () => {
  it('reads an unknown card kind as text and shows the display it was given', () => {
    const answer = clone(admin);
    answer.cards.items[0].kind = 'gauge';

    expect(parseHome(answer).cards.items[0]).toMatchObject({ kind: 'text', display: '268' });
  });

  it('reads an unknown state as ok, an unknown tone as default and keeps a known error', () => {
    const answer = clone(admin);
    answer.cards.items[0].state = 'stale';
    answer.cards.items[0].tone = 'loud';
    answer.cards.items[1].state = 'error';
    answer.cards.items[1].value = null;

    const [first, second] = parseHome(answer).cards.items;
    expect(first).toMatchObject({ state: 'ok', tone: 'default' });
    expect(second).toMatchObject({ state: 'error', value: null });
  });

  it('gives an icon the app does not have the neutral circle', () => {
    const answer = clone(admin);
    answer.cards.items[0].icon = 'rocket';
    answer.needs_you[0].icon = 'not-an-icon';
    answer.quick_actions.items[0].icon = '';
    answer.shortcuts[0].icon = 42;

    const home = parseHome(answer);
    expect(home.cards.items[0].icon).toBe(FALLBACK_ICON);
    expect(home.needs_you[0].icon).toBe(FALLBACK_ICON);
    expect(home.quick_actions.items[0].icon).toBe(FALLBACK_ICON);
    expect(home.shortcuts[0].icon).toBe(FALLBACK_ICON);
    expect(FALLBACK_ICON).toBe('circle-dash');
  });

  it('draws no greeting icon for an icon the app does not have', () => {
    const answer = clone(admin);
    answer.greeting.line_icon = 'nope';

    expect(parseHome(answer).greeting.line_icon).toBeNull();
  });

  it('leaves out a list row that cannot be used and keeps the others', () => {
    const answer = clone(admin);
    answer.cards.items.push(null, 'text', { label: 'No id' }, { id: '' });
    answer.needs_you.unshift({ key: 'x', count: 2 });
    answer.shortcuts.push(7);

    const home = parseHome(answer);
    expect(home.cards.items).toHaveLength(4);
    expect(home.needs_you).toHaveLength(2);
    expect(home.shortcuts).toHaveLength(2);
  });

  it('turns a missing or damaged block into an empty one instead of failing', () => {
    const home = parseHome({ profile: 'employee', cards: 'nope', quick_actions: 5, highlights: [], greeting: null, proposed: {} });

    expect(home.profile).toBe('employee');
    expect(home.profile_options).toEqual([]);
    expect(home.previewing).toBe(false);
    expect(home.as_of).toBeNull();
    expect(home.greeting).toEqual({ first_name: '', date: '', line: '', line_icon: null });
    expect(home.can_approve).toBe(false);
    expect(home.needs_you).toEqual([]);
    expect(home.cards).toEqual({ title: '', items: [] });
    expect(home.proposed).toEqual({ title: '', items: [] });
    expect(home.shortcuts).toEqual([]);
    expect(home.quick_actions).toEqual({ order: [], editable: false, items: [] });
    expect(home.room_captain).toBeNull();
    expect(home.highlights).toEqual({ post: null, review: null });
  });

  it('fails only for an answer that is not a Home answer at all', () => {
    expect(() => parseHome(null)).toThrow();
    expect(() => parseHome('<html>')).toThrow();
    expect(() => parseHome({})).toThrow();
    expect(() => parseHome({ profile: '' })).toThrow();
    expect(homeSchema.safeParse({ profile: 'admin' }).success).toBe(true);
  });

  it('clamps a progress to 0 to 1 and drops one that is not a number', () => {
    const answer = clone(admin);
    answer.proposed.items[0].progress = 4;
    answer.proposed.items[1].progress = 'half';

    const [first, second] = parseHome(answer).proposed.items;
    expect(first.progress).toBe(1);
    expect(second.progress).toBeNull();
  });

  it('turns a badge without text into no badge and keeps a money badge', () => {
    const answer = clone(admin);
    answer.quick_actions.items[0].badge = { kind: 'count', display: '' };

    const items = parseHome(answer).quick_actions.items;
    expect(items[0].badge).toBeNull();
    expect(items[1].badge).toEqual({ kind: 'money', display: '$412.50' });
  });

  it('reads a room number that came as a number, and a missing block', () => {
    const answer = clone(employee);
    answer.room_captain = { ...answer.room_captain, room_number: 214, block: null };

    expect(parseHome(answer).room_captain).toMatchObject({ room_number: '214', block: null });
  });
});

describe('one card, for the retry of a card', () => {
  it('parses the same shape as an item of the grid', () => {
    expect(parseHomeCard(admin.cards.items[0])).toMatchObject({ id: 'employees', kind: 'count', value: 268 });
    expect(() => parseHomeCard({ label: 'No id' })).toThrow();
  });
});

describe('the Inbox counts', () => {
  it('reads the numbers, the badge and the key and count of each row', () => {
    const counts = parseInboxCounts({
      counts: { 'exit_pass.pending': 14, 'notification.unread': 3, junk: 'x' },
      badge: 17,
      rows: [{ key: 'exit_pass.pending', count: 14, title: 'ignored', route: '/m/exit_pass/pending' }, { key: '', count: 1 }, { count: 2 }, null],
    });

    expect(counts).toEqual({
      counts: { 'exit_pass.pending': 14, 'notification.unread': 3 },
      badge: 17,
      rows: [{ key: 'exit_pass.pending', count: 14 }],
    });
  });

  it('never throws: anything else is empty', () => {
    for (const value of [null, undefined, 'x', 4, [], { counts: [], badge: 'many', rows: 'no' }]) {
      expect(parseInboxCounts(value)).toEqual({ counts: {}, badge: 0, rows: [] });
    }
  });
});
