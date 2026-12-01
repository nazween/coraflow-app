import type { Person } from '@/features/workflow';

import { parseEvent } from '../../schemas';
import {
  MESSAGE_ENDS_BEFORE,
  MESSAGE_LOCATION_REQUIRED,
  MESSAGE_NAME_REQUIRED,
  MESSAGE_PLACES_REQUIRED,
  MESSAGE_STARTS_REQUIRED,
  MESSAGE_TEAMS_FIX,
  buildCreateBody,
  buildUpdateBody,
  emptyFormValues,
  isEmptyBody,
  makeEventFormSchema,
  messagePlacesFloor,
  parseBroadcastResult,
  parseStaff,
  placesOf,
  valuesOfEvent,
  visibilityOf,
} from '../schemas';
import type { EventFormValues } from '../types';
import { wireEvent } from '../../testing/portal';

const START = '2099-03-14T14:00:00+05:00';
const END = '2099-03-14T16:00:00+05:00';
const p = (n: number): Person => ({ id: 800 + n, staff_id: `TEST08${String(n).padStart(2, '0')}`, name: `Sample Person ${n}` });

function valid(overrides: Partial<EventFormValues> = {}): EventFormValues {
  return { ...emptyFormValues(), name: 'Beach football', starts_at: START, places: '20', ...overrides };
}

const issuesOf = (values: EventFormValues, rules = {}) => {
  const result = makeEventFormSchema(rules).safeParse(values);
  if (result.success) return {};
  const found: Record<string, string> = {};
  for (const issue of result.error.issues) found[String(issue.path[0])] ??= issue.message;
  return found;
};

describe('the form rules', () => {
  it('accepts an individual event with a name, a start and its places', () => {
    expect(issuesOf(valid())).toEqual({});
  });

  it('asks for a name, a start and the places of an empty form', () => {
    expect(issuesOf(emptyFormValues())).toEqual({
      name: MESSAGE_NAME_REQUIRED,
      starts_at: MESSAGE_STARTS_REQUIRED,
      places: MESSAGE_PLACES_REQUIRED,
    });
  });

  it('does not take a name of spaces, or one over 255 characters', () => {
    expect(issuesOf(valid({ name: '   ' })).name).toBe(MESSAGE_NAME_REQUIRED);
    expect(issuesOf(valid({ name: 'x'.repeat(256) })).name).toBe('Keep the name to 255 characters.');
    expect(issuesOf(valid({ name: 'x'.repeat(255) }))).toEqual({});
  });

  it('limits the type, the place and the description', () => {
    expect(issuesOf(valid({ type: 'x'.repeat(256) })).type).toMatch(/255/);
    expect(issuesOf(valid({ location: 'x'.repeat(256) })).location).toMatch(/255/);
    expect(issuesOf(valid({ description: 'x'.repeat(5001) })).description).toMatch(/5,000/);
  });

  it('lets the end stay empty, equal the start, or come after it, and refuses an end before the start', () => {
    expect(issuesOf(valid({ ends_at: '' }))).toEqual({});
    expect(issuesOf(valid({ ends_at: START }))).toEqual({});
    expect(issuesOf(valid({ ends_at: END }))).toEqual({});
    expect(issuesOf(valid({ ends_at: '2099-03-14T13:59:00+05:00' })).ends_at).toBe(MESSAGE_ENDS_BEFORE);
  });

  it('compares the moments, not the texts: another offset is the same moment', () => {
    expect(issuesOf(valid({ ends_at: '2099-03-14T09:00:00Z' }))).toEqual({});
    expect(issuesOf(valid({ ends_at: '2099-03-14T08:59:00Z' })).ends_at).toBe(MESSAGE_ENDS_BEFORE);
  });

  it('wants the places of an individual event to be a whole number from 1 to 100,000', () => {
    for (const bad of ['', '0', '-3', '1.5', 'abc', '100001', '1234567']) {
      expect(issuesOf(valid({ places: bad })).places).toBe(MESSAGE_PLACES_REQUIRED);
    }
    expect(issuesOf(valid({ places: '1' }))).toEqual({});
    expect(issuesOf(valid({ places: '100000' }))).toEqual({});
    expect(placesOf(' 40 ')).toBe(40);
    expect(placesOf('40x')).toBeNull();
  });

  it('does not ask a team event for typed places: they are teams x players', () => {
    expect(issuesOf(valid({ mode: 'team', places: '' }))).toEqual({});
  });

  it('refuses a team event whose teams hold a person twice or too many people, and says to fix the teams', () => {
    const twice = valid({ mode: 'team', team_join_mode: 'prefill', teams: [{ name: 'A', leader: p(1), members: [] }, { name: 'B', leader: null, members: [p(1)] }] });
    expect(issuesOf(twice).teams).toBe(MESSAGE_TEAMS_FIX);
    const tooMany = valid({ mode: 'team', team_join_mode: 'prefill', players_per_team: 2, teams: [{ name: 'A', leader: p(1), members: [p(2), p(3)] }, { name: 'B', leader: null, members: [] }] });
    expect(issuesOf(tooMany).teams).toBe(MESSAGE_TEAMS_FIX);
  });

  it('refuses a number of teams or players outside the server\'s range', () => {
    expect(issuesOf(valid({ mode: 'team', team_count: 0 })).team_count).toMatch(/1 to 100/);
    expect(issuesOf(valid({ mode: 'team', team_count: 101 })).team_count).toMatch(/1 to 100/);
    expect(issuesOf(valid({ mode: 'team', players_per_team: 0 })).players_per_team).toMatch(/1 to 1,000/);
  });

  describe('when changing an event', () => {
    it('wants the places of either kind of event, and not below the people on it', () => {
      expect(issuesOf(valid({ mode: 'team', places: '' }), { editing: true }).places).toBe(MESSAGE_PLACES_REQUIRED);
      expect(issuesOf(valid({ places: '11' }), { editing: true, floor: 12 }).places).toBe(messagePlacesFloor(12));
      expect(issuesOf(valid({ places: '12' }), { editing: true, floor: 12 })).toEqual({});
      expect(messagePlacesFloor(1)).toBe('One person is on this event, so it needs at least 1 place.');
    });

    it('will not empty the place of an event that has one, and lets an event with no place stay without one', () => {
      expect(issuesOf(valid({ location: '' }), { editing: true, locationRequired: true }).location).toBe(MESSAGE_LOCATION_REQUIRED);
      expect(issuesOf(valid({ location: '  ' }), { editing: true, locationRequired: true }).location).toBe(MESSAGE_LOCATION_REQUIRED);
      expect(issuesOf(valid({ location: 'Sample Hall' }), { editing: true, locationRequired: true })).toEqual({});
      expect(issuesOf(valid({ location: '' }), { editing: true })).toEqual({});
      expect(issuesOf(valid({ location: '' }))).toEqual({});
      expect(MESSAGE_LOCATION_REQUIRED).toBe("Enter where the event is. The place can't be cleared.");
    });

    it('does not check the teams: they cannot be changed', () => {
      const broken = valid({ places: '20', teams: [{ name: 'A', leader: p(1), members: [] }, { name: 'B', leader: p(1), members: [] }] });
      expect(issuesOf({ ...broken, mode: 'team' }, { editing: true })).toEqual({});
    });
  });
});

describe('the body of a new individual event', () => {
  it('has the name, the start, the places, the visibility and that nobody is told', () => {
    expect(buildCreateBody(valid())).toEqual({
      name: 'Beach football',
      starts_at: START,
      max_participants: 20,
      visibility: 'Private',
      mode: 'individual',
      notify: false,
    });
  });

  it('trims the texts and leaves a blank optional one out', () => {
    const body = buildCreateBody(valid({ name: '  Beach football ', type: ' Sport ', description: '  ', location: ' Sample Beach ', ends_at: END, visibility: 'Public' }));
    expect(body).toMatchObject({ name: 'Beach football', type: 'Sport', location: 'Sample Beach', ends_at: END, visibility: 'Public' });
    expect(body).not.toHaveProperty('description');
  });

  it('says which channel to tell staff by only when they are to be told', () => {
    expect(buildCreateBody(valid({ notify: false, notify_channel: 'both' }))).not.toHaveProperty('notify_channel');
    expect(buildCreateBody(valid({ notify: true, notify_channel: 'whatsapp' }))).toMatchObject({ notify: true, notify_channel: 'whatsapp' });
  });

  it('sends no team keys', () => {
    const body = buildCreateBody(valid());
    for (const key of ['team_count', 'players_per_team', 'team_join_mode', 'teams']) expect(body).not.toHaveProperty(key);
  });
});

describe('the body of a new team event', () => {
  const teams = [
    { name: 'Reds', leader: p(1), members: [p(2), p(3)] },
    { name: '', leader: null, members: [p(4)] },
  ];

  it('has the teams, the places as teams x players, and the staff IDs of leaders and members when the creator sets them', () => {
    const body = buildCreateBody(valid({ mode: 'team', places: '', team_count: 2, players_per_team: 4, team_join_mode: 'prefill', teams }));
    expect(body).toMatchObject({ mode: 'team', max_participants: 8, team_count: 2, players_per_team: 4, team_join_mode: 'prefill' });
    expect(body.teams).toEqual([
      { name: 'Reds', leader_staff_id: 'TEST0801', member_staff_ids: ['TEST0802', 'TEST0803'] },
      { member_staff_ids: ['TEST0804'] },
    ]);
  });

  it('sends no members when people choose their team, but still the leaders', () => {
    const body = buildCreateBody(valid({ mode: 'team', places: '', team_count: 2, players_per_team: 4, team_join_mode: 'join_later', teams }));
    expect(body.team_join_mode).toBe('join_later');
    expect(body.teams).toEqual([{ name: 'Reds', leader_staff_id: 'TEST0801' }, {}]);
  });

  it('sends exactly as many teams as there are', () => {
    const body = buildCreateBody(valid({ mode: 'team', team_count: 1, teams }));
    expect(body.teams).toHaveLength(1);
  });
});

describe('the body of a change', () => {
  const event = parseEvent(wireEvent({ id: 7, name: 'Beach football', type: 'Sport', description: 'On the sand.', location: 'Sample Beach', visibility: 'Public', max_participants: 10 }))!;
  const initial = valuesOfEvent(event);

  it('starts the form from the event', () => {
    expect(initial).toMatchObject({ name: 'Beach football', type: 'Sport', location: 'Sample Beach', visibility: 'Public', places: '10', starts_at: START, ends_at: END });
  });

  it('is empty when nothing was changed, whatever the spaces', () => {
    expect(isEmptyBody(buildUpdateBody(initial, initial))).toBe(true);
    expect(isEmptyBody(buildUpdateBody(initial, { ...initial, name: ' Beach football  ' }))).toBe(true);
  });

  it('holds only the fields that were changed', () => {
    expect(buildUpdateBody(initial, { ...initial, name: 'Beach volleyball', places: '12', visibility: 'Private' })).toEqual({
      name: 'Beach volleyball',
      max_participants: 12,
      visibility: 'Private',
    });
  });

  it('says null for a type, a description or an end that was emptied, and a text for one that was filled', () => {
    expect(buildUpdateBody(initial, { ...initial, type: '', description: '', ends_at: '' })).toEqual({ type: null, description: null, ends_at: null });
    const bare = valuesOfEvent(parseEvent(wireEvent({ type: null, description: null, ends_at: null }))!);
    expect(isEmptyBody(buildUpdateBody(bare, bare))).toBe(true);
    expect(buildUpdateBody(bare, { ...bare, type: 'Party', ends_at: END })).toEqual({ type: 'Party', ends_at: END });
  });

  it('never sends an emptied place: the server refuses a blank location', () => {
    expect(isEmptyBody(buildUpdateBody(initial, { ...initial, location: '' }))).toBe(true);
    expect(isEmptyBody(buildUpdateBody(initial, { ...initial, location: '   ' }))).toBe(true);
    expect(buildUpdateBody(initial, { ...initial, location: ' Sample Hall ' })).toEqual({ location: 'Sample Hall' });
  });

  it('reads the visibility in either letter case, and Private for anything else', () => {
    expect(visibilityOf('public')).toBe('Public');
    expect(visibilityOf('PUBLIC')).toBe('Public');
    expect(visibilityOf('Private')).toBe('Private');
    expect(visibilityOf('')).toBe('Private');
    expect(visibilityOf(null)).toBe('Private');
  });
});

describe('the answers', () => {
  it('reads the people of a staff search and leaves out a row with no staff ID or name', () => {
    const people = parseStaff([
      { id: 1, staff_id: 'TEST0901', name: 'Sample Person 1', department: 'Front Office', position: null, avatar_url: null },
      { id: 2, staff_id: '', name: 'No staff ID' },
      { id: 3, staff_id: 'TEST0903', name: ' ' },
      'nonsense',
    ]);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ staff_id: 'TEST0901', name: 'Sample Person 1', department: 'Front Office' });
    expect(parseStaff({ not: 'a list' })).toEqual([]);
  });

  it('reads the counts of a broadcast, and takes a missing count as 0', () => {
    expect(parseBroadcastResult({ queued: 2, invites_created: 5, whatsapp_sent: 3, emails_queued: 4 })).toEqual({ queued: 2, invites_created: 5, whatsapp_sent: 3, emails_queued: 4 });
    expect(parseBroadcastResult({ queued: 1 })).toEqual({ queued: 1, invites_created: 0, whatsapp_sent: 0, emails_queued: 0 });
    expect(parseBroadcastResult(null)).toEqual({ queued: 0, invites_created: 0, whatsapp_sent: 0, emails_queued: 0 });
  });
});
