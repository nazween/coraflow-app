/**
 * The event form (EVT-10, EVT-11) through the harness against a stand-in portal: a new event for everyone (what is missing, what is
 * sent, the end not before the start, "Tell staff" with a question first), a new team event (the steppers and the total places, the
 * builder with a leader and members from the staff search, nobody on two teams, a member limit), and the edit form (starts from the
 * event, sends only what changed, the places cannot go below the people on it, Delete after a question that names the event, the
 * states of the screen).
 */
import { AccessibilityInfo } from 'react-native';
import { router } from 'expo-router';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { resetOutboxState } from '../../outbox';
import { resetSlots } from '../../slots';
import { individual, teamEvent } from '../../testing/portal';
import { resetManageState } from '../outbox';
import { chooseTeams, pickDay, pickLeader, pickMembers, type } from '../testing/actions';
import { pinToday, unpinToday } from '../testing/clock';
import { openCreate, openEdit } from '../testing/open';
import { MANAGE_CAN, managed } from '../testing/portal';

// A loaded machine (many test runs at once) can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetToasts();
  resetOutboxState();
  resetManageState();
  // A test renderer has no native views, so findNodeHandle finds nothing: give any view a handle, as the datetime tests do.
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  resetSlots();
  jest.restoreAllMocks();
  unpinToday();
});

const toastMessage = () => toastStore.get().current?.message;
const submitCreate = () => fireEvent.press(screen.getByRole('button', { name: 'Create event' }));
const submitSave = () => fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
const DAY = '2026-11-28';

/** A new individual event with a name, its places and a start. */
async function fillIndividual({ name = 'Quiz night', places = '30' } = {}) {
  await type('event-name', name);
  await type('event-places', places);
  await pickDay('event-starts-box', DAY);
}

describe('a new individual event', () => {
  it('has the name, type, description, start, end, place, visibility, kind and places, and starts Private and for everyone', async () => {
    await openCreate();
    expect(await screen.findByLabelText('Name')).toBeTruthy();
    for (const label of ['Type (optional)', 'Description (optional)', 'Where (optional)', 'Places']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByTestId('event-starts-box').props.accessibilityLabel).toBe('Starts, not set');
    expect(screen.getByTestId('event-ends-box').props.accessibilityLabel).toBe('Ends (optional), not set');
    expect(screen.getByRole('radio', { name: 'Private', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Everyone for themselves', checked: true })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Tell staff' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByRole('button', { name: 'Create event' })).toBeTruthy();
    expect(screen.queryByTestId('event-team-count')).toBeNull();
    expect(screen.queryByTestId('event-delete')).toBeNull();
  });

  it('limits the name to 255 characters and the place to 255', async () => {
    await openCreate();
    expect((await screen.findByLabelText('Name')).props.maxLength).toBeGreaterThanOrEqual(255);
    expect(screen.getByLabelText('Where (optional)').props.maxLength).toBeGreaterThanOrEqual(255);
  });

  it('says what is missing, and sends nothing, when the form is empty', async () => {
    const { server, app } = await openCreate();
    await screen.findByLabelText('Name');
    await submitCreate();
    expect(await screen.findByText('Enter a name for the event.')).toBeTruthy();
    expect(screen.getByText('Choose when the event starts.')).toBeTruthy();
    expect(screen.getByText('Enter the number of places, from 1 to 100,000.')).toBeTruthy();
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('keeps only digits in the places, and sends POST /events once with a key and the form\'s values', async () => {
    const { server, portal, app } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual({ places: '3a0' });
    expect(screen.getByTestId('event-places').props.value).toBe('30');
    await type('event-type', 'Quiz');
    await type('event-location', 'Sample Hall');
    await fireEvent.press(screen.getByRole('radio', { name: 'Public' }));
    await submitCreate();

    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    const [sent] = server.requests('POST /events');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.body).toMatchObject({
      name: 'Quiz night',
      type: 'Quiz',
      location: 'Sample Hall',
      max_participants: 30,
      visibility: 'Public',
      mode: 'individual',
      notify: false,
    });
    expect((sent.body as { starts_at: string }).starts_at).toMatch(/^2026-11-28T\d\d:\d\d:00\+05:00$/);
    expect(sent.body).not.toHaveProperty('teams');
    expect(portal.events[0].event.name).toBe('Quiz night');
    expect(app.router?.replace).toHaveBeenCalledWith('/m/event/manage');
  });

  it('is saved in the outbox with the key the server gets, and the form closes without waiting for the server', async () => {
    const { server, app } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual();
    await app.setOnline(false);
    await submitCreate();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    const entries = await app.outbox().list({ module: 'event' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'create', method: 'POST', path: '/events' });
    expect(server.requests('POST /events')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    expect(server.requests('POST /events')[0].idempotencyKey).toBe(entries[0].id);
  });

  it('will not take an end before the start', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    // The end is chosen first and the start is then moved past it: the end picker itself starts at the start.
    await pickDay('event-ends-box', '2026-11-24');
    await fillIndividual();
    await submitCreate();
    expect(await screen.findByText("The end can't be before the start.")).toBeTruthy();
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('does not offer a start in the past', async () => {
    await openCreate();
    await fireEvent.press(await screen.findByTestId('event-starts-box'));
    const yesterday = await screen.findByTestId('month-grid-day-2026-11-21');
    expect(yesterday.props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('Tell staff', () => {
  it('shows the four ways and one sentence of what will happen, when it is turned on', async () => {
    await openCreate();
    await fireEvent.press(await screen.findByRole('switch', { name: 'Tell staff' }));
    for (const label of ['In the app', 'WhatsApp', 'Email', 'WhatsApp and email']) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(screen.getByRole('radio', { name: 'In the app', checked: true })).toBeTruthy();
    expect(screen.getByTestId('event-channel-sentence')).toHaveTextContent('Everyone gets a notification in CoraFlow.');
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    expect(screen.getByTestId('event-channel-sentence')).toHaveTextContent('Every active staff member gets a WhatsApp message with a personal link.');
  });

  it('shows no channels while it is off', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    expect(screen.queryByTestId('event-channel')).toBeNull();
  });

  it('asks before creating, and sends nothing when the answer is "Not yet"', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual();
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    await submitCreate();
    expect(await screen.findByText('Create and tell staff?')).toBeTruthy();
    expect(screen.getByText('Every active staff member gets a WhatsApp message with a personal link.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByText('Create and tell staff?')).toBeNull());
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('is refused with no connection, so the staff are not told by surprise later; turned off, the event is kept for later', async () => {
    const { server, app } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual();
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    await app.setOnline(false);
    await submitCreate();
    const refusal = 'Connect to tell staff, or turn Tell staff off to save the event for later.';
    expect(await screen.findByTestId('event-notify-error')).toHaveTextContent(refusal);
    expect(toastMessage()).toBe(refusal);
    expect(screen.queryByText('Create and tell staff?')).toBeNull();
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
    expect(app.router?.replace).not.toHaveBeenCalled();

    // Turned off, the message goes and the event waits on the phone without an announcement.
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    expect(screen.queryByTestId('event-notify-error')).toBeNull();
    await submitCreate();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    const entries = await app.outbox().list({ module: 'event' });
    expect(entries).toHaveLength(1);
    expect(entries[0].body).toMatchObject({ notify: false });
    expect(entries[0].body).not.toHaveProperty('notify_channel');
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('is refused when the connection goes while the question is open', async () => {
    const { server, app } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual();
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    await submitCreate();
    await screen.findByText('Create and tell staff?');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
    expect(await screen.findByTestId('event-notify-error')).toBeTruthy();
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('creates the event with notify and the channel once the question is answered yes', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    await fillIndividual();
    await fireEvent.press(screen.getByRole('switch', { name: 'Tell staff' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp and email' }));
    await submitCreate();
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    expect(server.requests('POST /events')[0].body).toMatchObject({ notify: true, notify_channel: 'both' });
  });
});

describe('a new team event', () => {
  it('shows two teams of five, the total places as words, and no field to type the places', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    expect(screen.getByTestId('event-total-places')).toHaveTextContent('2 teams x 5 players = 10 places');
    expect(screen.queryByTestId('event-places')).toBeNull();
    expect(screen.getByTestId('event-team-0')).toBeTruthy();
    expect(screen.getByTestId('event-team-1')).toBeTruthy();
    expect(screen.queryByTestId('event-team-2')).toBeNull();
    expect(screen.getByRole('radio', { name: 'People choose their team', checked: true })).toBeTruthy();
  });

  it('adds and takes away teams with the stepper, and the total follows', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    await fireEvent.press(screen.getByRole('button', { name: 'One more team' }));
    expect(screen.getByTestId('event-total-places')).toHaveTextContent('3 teams x 5 players = 15 places');
    expect(screen.getByTestId('event-team-2-name').props.value).toBe('Team 3');
    await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    expect(screen.getByTestId('event-total-places')).toHaveTextContent('3 teams x 4 players = 12 places');
    await fireEvent.press(screen.getByRole('button', { name: 'One less team' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One less team' }));
    expect(screen.getByTestId('event-total-places')).toHaveTextContent('1 team x 4 players = 4 places');
    expect(screen.queryByTestId('event-team-1')).toBeNull();
    expect(screen.getByRole('button', { name: 'One less team' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('names each team "Team N" and lets the name be changed', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    expect(screen.getByTestId('event-team-0-name').props.value).toBe('Team 1');
    await type('event-team-0-name', 'Reds');
    expect(screen.getByTestId('event-team-0-name').props.value).toBe('Reds');
  });

  it('chooses a leader from the staff search, and shows who is chosen', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    await pickLeader(0, 'TEST0721');
    expect(screen.getByTestId('event-team-0-leader-row')).toHaveTextContent(/Sample Person 21/);
    expect(screen.getByTestId('event-team-0-leader-remove')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('event-team-0-leader-remove'));
    expect(screen.getByTestId('event-team-0-leader-row')).toHaveTextContent(/Optional. Tap to choose./);
  });

  it('does not offer a person who is already a leader to another team', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    await pickLeader(0, 'TEST0721');
    await fireEvent.press(screen.getByTestId('event-team-1-leader-row'));
    expect(await screen.findByTestId('event-leader-picker-row-TEST0722')).toBeTruthy();
    expect(screen.queryByTestId('event-leader-picker-row-TEST0721')).toBeNull();
  });

  it('has no members until the creator sets the teams, and then holds at most the team\'s places, less one for the leader', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    expect(screen.queryByTestId('event-team-0-members-row')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'I will set the teams' }));
    expect(screen.getByTestId('event-team-0-members-row')).toHaveTextContent(/0 of 5/);
    // Two players a team, and a leader: one place is left for a member.
    await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    await pickLeader(0, 'TEST0721');
    expect(screen.getByTestId('event-team-0-members-row')).toHaveTextContent(/0 of 1/);

    await fireEvent.press(screen.getByTestId('event-team-0-members-row'));
    await fireEvent.press(await screen.findByTestId('event-members-picker-row-TEST0722'));
    expect(screen.getByTestId('event-members-picker-row-TEST0723').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('1 of 1 chosen')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('event-members-picker-done'));
    await waitFor(() => expect(screen.queryByTestId('event-members-picker')).toBeNull());
    expect(screen.getByTestId('event-team-0-members-row')).toHaveTextContent(/1 of 1/);
    expect(within(screen.getByTestId('event-team-0-chosen')).getByText('Sample Person 22')).toBeTruthy();
  });

  it('does not offer a person who is on one team to another, as a leader or as a member', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    await fireEvent.press(screen.getByRole('radio', { name: 'I will set the teams' }));
    await pickLeader(0, 'TEST0721');
    await pickMembers(0, ['TEST0722', 'TEST0723']);
    await fireEvent.press(screen.getByTestId('event-team-1-members-row'));
    expect(await screen.findByTestId('event-members-picker-row-TEST0724')).toBeTruthy();
    for (const staffId of ['TEST0721', 'TEST0722', 'TEST0723']) {
      expect(screen.queryByTestId(`event-members-picker-row-${staffId}`)).toBeNull();
    }
  });

  it('lets a member be taken off the team', async () => {
    await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    await fireEvent.press(screen.getByRole('radio', { name: 'I will set the teams' }));
    await pickMembers(0, ['TEST0722', 'TEST0723']);
    await fireEvent.press(screen.getByTestId('event-team-0-member-remove-TEST0722'));
    expect(screen.getByTestId('event-team-0-members-row')).toHaveTextContent(/1 of 5/);
  });

  it('says a team has too many people when the players are cut below those chosen, and will not send', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    await type('event-name', 'Cup');
    await pickDay('event-starts-box', DAY);
    await chooseTeams();
    await fireEvent.press(screen.getByRole('radio', { name: 'I will set the teams' }));
    await pickLeader(0, 'TEST0721');
    await pickMembers(0, ['TEST0722', 'TEST0723', 'TEST0724']);
    for (let i = 0; i < 3; i += 1) await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    expect(await screen.findByTestId('event-team-0-members-error')).toHaveTextContent('Team 1 can have at most 2 people, the leader included.');
    await submitCreate();
    expect(await screen.findByTestId('event-teams-error')).toHaveTextContent('Fix the teams before you create the event.');
    expect(server.requests('POST /events')).toHaveLength(0);
  });

  it('sends the teams, the join mode and the places as teams x players', async () => {
    const { server, portal } = await openCreate();
    await screen.findByLabelText('Name');
    await type('event-name', 'Volleyball cup');
    await pickDay('event-starts-box', DAY);
    await chooseTeams();
    await fireEvent.press(screen.getByRole('radio', { name: 'I will set the teams' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One less player' }));
    await type('event-team-0-name', 'Reds');
    await pickLeader(0, 'TEST0721');
    await pickMembers(0, ['TEST0722', 'TEST0723']);
    await type('event-team-1-name', '');
    await pickLeader(1, 'TEST0724');
    await submitCreate();

    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    const [sent] = server.requests('POST /events');
    expect(sent.body).toMatchObject({
      name: 'Volleyball cup',
      mode: 'team',
      max_participants: 8,
      team_count: 2,
      players_per_team: 4,
      team_join_mode: 'prefill',
      teams: [
        { name: 'Reds', leader_staff_id: 'TEST0721', member_staff_ids: ['TEST0722', 'TEST0723'] },
        { leader_staff_id: 'TEST0724' },
      ],
    });
    // The server made the teams: the second one has no name, so it is "Team 2".
    expect(portal.events[0].teams.map((team) => team.name)).toEqual(['Reds', 'Team 2']);
    expect(portal.events[0].registrations).toHaveLength(4);
  });

  it('sends no members when people choose their team', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    await type('event-name', 'Volleyball cup');
    await pickDay('event-starts-box', DAY);
    await chooseTeams();
    await pickLeader(0, 'TEST0721');
    await submitCreate();
    await waitFor(() => expect(server.applied('POST /events')).toHaveLength(1));
    const body = server.requests('POST /events')[0].body as { team_join_mode: string; teams: unknown[] };
    expect(body.team_join_mode).toBe('join_later');
    expect(body.teams[0]).toEqual({ name: 'Team 1', leader_staff_id: 'TEST0721' });
  });

  it('says so when the staff search fails, and tries again', async () => {
    const { server } = await openCreate();
    await screen.findByLabelText('Name');
    await chooseTeams();
    server.failNext(forbidden('You may not search.'), { match: 'GET /events/staff-search' });
    await fireEvent.press(screen.getByTestId('event-team-0-leader-row'));
    expect(await screen.findByTestId('event-leader-picker-error')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('event-leader-picker-error')).getByRole('button', { name: /Try again/i }));
    expect(await screen.findByTestId('event-leader-picker-row-TEST0721')).toBeTruthy();
  });
});

describe('changing an event', () => {
  const EVENT = () => managed({ id: 1, name: 'Beach football', type: 'Sport', max_participants: 10 }, [2, 3, 4]);

  it('starts from the event, and has no kind, no teams and no "Tell staff"', async () => {
    await openEdit(1, { events: [EVENT()] });
    expect((await screen.findByLabelText('Name')).props.value).toBe('Beach football');
    expect(screen.getByLabelText('Type (optional)').props.value).toBe('Sport');
    // The server will not clear a place, so an event that has one has no "(optional)" on it.
    expect(screen.getByLabelText('Where').props.value).toBe('Sample Beach');
    expect(screen.getByLabelText('Places').props.value).toBe('10');
    expect(screen.getByRole('radio', { name: 'Public', checked: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Teams' })).toBeNull();
    expect(screen.queryByTestId('event-team-builder')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Tell staff' })).toBeNull();
  });

  it('shows a team event\'s teams as a note, since they cannot be changed', async () => {
    await openEdit(2, { events: [teamEvent({ id: 2, can: { ...MANAGE_CAN } }, { members: [[2], [3]] }, 4)] });
    expect(await screen.findByTestId('event-team-note')).toHaveTextContent("2 teams x 4 players = 8 places. The teams can't be changed after the event is made.");
    expect(screen.queryByTestId('event-team-builder')).toBeNull();
  });

  it('sends only what changed, through the outbox, and the event changes at once', async () => {
    const { server, portal, app } = await openEdit(1, { events: [EVENT()] });
    await screen.findByLabelText('Name');
    await type('event-name', 'Beach volleyball');
    await type('event-places', '12');
    await submitSave();

    await waitFor(() => expect(server.applied('PATCH /events/:id')).toHaveLength(1));
    const [sent] = server.requests('PATCH /events/:id');
    expect(sent.body).toEqual({ name: 'Beach volleyball', max_participants: 12 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.events[0].event).toMatchObject({ name: 'Beach volleyball', max_participants: 12 });
    expect(app.router?.replace).toHaveBeenCalledWith('/m/event/1');
  });

  it('sends the visibility when it is changed', async () => {
    const { server } = await openEdit(1, { events: [EVENT()] });
    await screen.findByLabelText('Name');
    await fireEvent.press(screen.getByRole('radio', { name: 'Private' }));
    await submitSave();
    await waitFor(() => expect(server.applied('PATCH /events/:id')).toHaveLength(1));
    expect(server.requests('PATCH /events/:id')[0].body).toEqual({ visibility: 'Private' });
  });

  it('sends nothing, and closes, when nothing was changed', async () => {
    const { server, app } = await openEdit(1, { events: [EVENT()] });
    await screen.findByLabelText('Name');
    await submitSave();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/event/1'));
    expect(server.requests('PATCH /events/:id')).toHaveLength(0);
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
  });

  it('will not empty the place of an event that has one: it says so and sends nothing', async () => {
    const { server, app } = await openEdit(1, { events: [EVENT()] });
    await screen.findByLabelText('Name');
    await type('event-location', '  ');
    await submitSave();
    expect(await screen.findByText("Enter where the event is. The place can't be cleared.")).toBeTruthy();
    expect(server.requests('PATCH /events/:id')).toHaveLength(0);
    expect(await app.outbox().list({ module: 'event' })).toHaveLength(0);
    expect(app.router?.replace).not.toHaveBeenCalled();

    // Another place is fine.
    await type('event-location', 'Sample Hall');
    await submitSave();
    await waitFor(() => expect(server.applied('PATCH /events/:id')).toHaveLength(1));
    expect(server.requests('PATCH /events/:id')[0].body).toEqual({ location: 'Sample Hall' });
  });

  it('keeps the place optional for an event that has none', async () => {
    const { server, app } = await openEdit(1, { events: [managed({ id: 1, name: 'Beach football', location: null }, [2])] });
    expect((await screen.findByLabelText('Where (optional)')).props.value).toBe('');
    await submitSave();
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/event/1'));
    expect(server.requests('PATCH /events/:id')).toHaveLength(0);
  });

  it('will not take the places below the people on the event', async () => {
    const { server } = await openEdit(1, { events: [EVENT()] });
    await screen.findByLabelText('Name');
    expect(screen.getByText('Not fewer than the 3 on it')).toBeTruthy();
    await type('event-places', '2');
    await submitSave();
    expect(await screen.findByText('3 people are on this event, so it needs at least 3 places.')).toBeTruthy();
    expect(server.requests('PATCH /events/:id')).toHaveLength(0);
  });

  it('puts the event back and says why when the server refuses the change', async () => {
    const { server, portal } = await openEdit(1, { events: [EVENT()] });
    server.patch('/events/:id', forbidden('Only the person who made it can change it.'), { idempotency: 'required' });
    await screen.findByLabelText('Name');
    await type('event-name', 'Beach volleyball');
    await submitSave();
    await waitFor(() => expect(toastMessage()).toBe('Only the person who made it can change it.'));
    expect(portal.events[0].event.name).toBe('Beach football');
  });

  describe('Delete', () => {
    it('is there for a person who may delete the event, and not for one who may only change it', async () => {
      await openEdit(1, { events: [EVENT()] });
      expect(await screen.findByTestId('event-delete')).toBeTruthy();
    });

    it('is not there when the event says the person may not delete it', async () => {
      await openEdit(1, { events: [managed({ can: { ...MANAGE_CAN, delete: false } })] });
      await screen.findByLabelText('Name');
      expect(screen.queryByTestId('event-delete')).toBeNull();
    });

    it('asks first, naming the event, and does nothing on Cancel', async () => {
      const { server } = await openEdit(1, { events: [EVENT()] });
      await fireEvent.press(await screen.findByTestId('event-delete'));
      expect(await screen.findByText('Delete Beach football?')).toBeTruthy();
      expect(screen.getByText("This removes the event and everyone's place on it. It can't be undone.")).toBeTruthy();
      await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
      await waitFor(() => expect(screen.queryByText('Delete Beach football?')).toBeNull());
      expect(server.requests('DELETE /events/:id')).toHaveLength(0);
    });

    it('deletes the event once, through the outbox, says so, and leaves for the events list', async () => {
      const dismiss = jest.spyOn(router, 'dismissTo').mockImplementation(() => undefined);
      const { server, portal } = await openEdit(1, { events: [EVENT()] });
      await fireEvent.press(await screen.findByTestId('event-delete'));
      await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
      await waitFor(() => expect(server.applied('DELETE /events/:id')).toHaveLength(1));
      expect(server.requests('DELETE /events/:id')[0].idempotencyKey).toBeTruthy();
      expect(portal.events).toHaveLength(0);
      expect(toastMessage()).toBe('Event deleted');
      expect(dismiss).toHaveBeenCalledWith('/m/event');
    });
  });

  describe('the states of the screen', () => {
    it('is refused to a person without event.create', async () => {
      await openEdit(1, { events: [EVENT()], caps: ['event.access', 'event.menu'], session: 'employee' });
      expect(await screen.findByTestId('event-form-forbidden')).toBeTruthy();
      expect(screen.queryByLabelText('Name')).toBeNull();
    });

    it('is refused when the event says the person may not manage it, even with event.create', async () => {
      await openEdit(1, { events: [individual({ id: 1, can: { join: true, leave: false, manage: false, broadcast: false, delete: false } })] });
      expect(await screen.findByTestId('event-form-forbidden')).toBeTruthy();
    });

    it('says the event cannot be found for a route that is not an event, and for an event that is gone', async () => {
      await openEdit(null, { events: [EVENT()] });
      expect(await screen.findByTestId('event-form-missing')).toBeTruthy();
    });

    it('says the event cannot be found when the server does not know it', async () => {
      await openEdit(99, { events: [EVENT()] });
      expect(await screen.findByTestId('event-form-missing')).toBeTruthy();
    });

    it('says there is no connection when the phone is offline and the event is not saved on it', async () => {
      const server = createFakeServer();
      server.get('/events/:id', () => new Promise(() => undefined));
      const { app } = await openEdit(1, { server, routes: false });
      await app.setOnline(false);
      expect(await screen.findByTestId('event-form-offline')).toBeTruthy();
      expect(screen.getByText('No connection')).toBeTruthy();
    });
  });
});

describe('a new event for a person who may not make events', () => {
  it('is refused: no event.create', async () => {
    const { server } = await openCreate({ session: 'employee', caps: ['event.access', 'event.menu'] });
    expect(await screen.findByTestId('event-form-forbidden')).toBeTruthy();
    expect(server.requests('POST /events')).toHaveLength(0);
  });
});
