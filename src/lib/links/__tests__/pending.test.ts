import {
  PENDING_LINK_TTL_MS,
  clearPendingLink,
  hasPendingLink,
  setPendingLink,
  takePendingLink,
} from '../pending';
import { resolveLink } from '../router';
import type { LinkInput } from '../types';

const T0 = Date.parse('2026-11-23T10:00:00Z');

beforeEach(() => {
  clearPendingLink();
});

describe('the one-slot pending link', () => {
  it('hands a stored link back once, then is empty', () => {
    expect(setPendingLink('coraflow://m/exit_pass/42', T0)).toBe(true);
    expect(hasPendingLink(T0)).toBe(true);
    expect(takePendingLink(T0 + 1000)).toBe('coraflow://m/exit_pass/42');
    expect(takePendingLink(T0 + 1000)).toBeNull();
    expect(hasPendingLink(T0 + 1000)).toBe(false);
  });

  it('is empty to begin with', () => {
    expect(takePendingLink(T0)).toBeNull();
    expect(hasPendingLink(T0)).toBe(false);
  });

  it('keeps one link only: a newer link replaces the older one', () => {
    setPendingLink('/tasks', T0);
    setPendingLink('/exitpass/7', T0 + 5);
    expect(takePendingLink(T0 + 10)).toBe('/exitpass/7');
    expect(takePendingLink(T0 + 10)).toBeNull();
  });

  it('drops a link that waited longer than the limit, and empties the slot', () => {
    setPendingLink('/tasks', T0);
    expect(hasPendingLink(T0 + PENDING_LINK_TTL_MS + 1)).toBe(false);
    expect(takePendingLink(T0 + PENDING_LINK_TTL_MS + 1)).toBeNull();
    expect(takePendingLink(T0 + 1)).toBeNull();
  });

  it('still hands back a link that waited exactly the limit', () => {
    setPendingLink('/tasks', T0);
    expect(takePendingLink(T0 + PENDING_LINK_TTL_MS)).toBe('/tasks');
  });

  it('is cleared by clearPendingLink (sign-out, end shift, wipe)', () => {
    setPendingLink('/tasks', T0);
    clearPendingLink();
    expect(takePendingLink(T0)).toBeNull();
  });

  it('survives a clock that moved backwards', () => {
    setPendingLink('/tasks', T0);
    expect(takePendingLink(T0 - 60_000)).toBe('/tasks');
  });

  it('uses the real clock when no time is given', () => {
    expect(setPendingLink('/tasks')).toBe(true);
    expect(takePendingLink()).toBe('/tasks');
  });
});

describe('what the slot refuses to keep', () => {
  it.each([
    ['the sign-in callback with its single-use code', 'coraflow://signin?code=abc123'],
    ['the sign-in callback with three slashes', 'coraflow:///signin?code=abc123'],
    ['the sign-in callback as a universal link', 'https://portal.coracoraresorts.com/a/signin?code=abc123'],
    ['an empty string', ''],
    ['spaces', '   '],
    ['null', null],
    ['undefined', undefined],
    ['a number', 7],
    ['an array', ['/tasks']],
    ['a very long string', `/tasks?${'a'.repeat(5000)}`],
  ])('does not store %s, and leaves an earlier link alone', (_label, input) => {
    setPendingLink('/tasks', T0);
    expect(setPendingLink(input as unknown as LinkInput, T0 + 1)).toBe(false);
    expect(takePendingLink(T0 + 2)).toBe('/tasks');
  });

  it('never keeps a sign-in code in the slot', () => {
    setPendingLink('coraflow://signin?code=abc123', T0);
    expect(takePendingLink(T0)).toBeNull();
  });
});

describe('push data in the slot', () => {
  it('keeps only route, url, type and notification_id, as text, in a copy', () => {
    const data = {
      route: '/m/exit_pass/42',
      url: '/exitpass',
      type: 'exit_pass_new',
      notification_id: 99,
      title: 'A title',
      body: 'Some text about a person',
      exit_pass_id: '42',
    };
    expect(setPendingLink(data, T0)).toBe(true);
    data.route = '/changed-later';
    expect(takePendingLink(T0)).toEqual({
      route: '/m/exit_pass/42',
      url: '/exitpass',
      type: 'exit_pass_new',
      notification_id: '99',
    });
  });

  it('leaves out values that are not text or number and trims the rest', () => {
    setPendingLink({ route: '  /m/task  ', url: null, type: {}, notification_id: undefined }, T0);
    expect(takePendingLink(T0)).toEqual({ route: '/m/task' });
  });

  it('keeps a push that has no route or url, so that the tap still opens the inbox later', () => {
    expect(setPendingLink({ notification_id: '5' }, T0)).toBe(true);
    expect(takePendingLink(T0)).toEqual({ notification_id: '5' });
    expect(setPendingLink({}, T0)).toBe(true);
    expect(takePendingLink(T0)).toEqual({});
  });

  it('never keeps a sign-in code that arrives as the route or url of push data', () => {
    const data = { route: 'coraflow://signin?code=abc123', url: 'coraflow:///signin?code=abc123', notification_id: '3' };
    expect(setPendingLink(data, T0)).toBe(true);
    const stored = takePendingLink(T0);
    expect(stored).toEqual({ notification_id: '3' });
    expect(JSON.stringify(stored)).not.toContain('abc123');
    const deps = { resolveWebUrl: () => null };
    expect(resolveLink(stored as LinkInput, deps)).toEqual(resolveLink(data, deps));
  });

  it('gives back something resolveLink reads the same as the original', () => {
    const deps = { resolveWebUrl: (url: string) => (url === '/tasks' ? '/m/task' : null) };
    const original = { url: '/tasks', notification_id: 5, title: 'x' };
    setPendingLink(original, T0);
    const stored = takePendingLink(T0) as LinkInput;
    expect(resolveLink(stored, deps)).toEqual(resolveLink(original, deps));
    expect(resolveLink(stored, deps)).toEqual({ route: '/m/task' });
  });
});
