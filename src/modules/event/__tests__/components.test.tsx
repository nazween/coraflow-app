/**
 * The three components of the module on their own, in each state (EVT-01, EVT-03 to EVT-06): the event card, the team card and
 * the Join button. The screens use them, and their own tests (and the flows) cover what the people do; these cover what each
 * state looks like and says, in light and dark.
 */
import { StyleSheet } from 'react-native';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderThemed } from '@/ui/primitives/testing';

import { EventCard, cardLabel } from '../components/EventCard';
import { EventPills } from '../components/EventPills';
import { JoinButton } from '../components/JoinButton';
import { SeatsBar } from '../components/SeatsBar';
import { TeamCard } from '../components/TeamCard';
import { parseEvent, parseTeam } from '../schemas';
import { PAST_END, PAST_START, person, teamEvent, wireEvent } from '../testing/portal';

const event = (overrides = {}) => parseEvent(wireEvent({ id: 5, ...overrides }))!;
const teamEv = (overrides = {}) => parseEvent(teamEvent({ id: 5, ...overrides }).event)!;
const noop = () => undefined;

describe('EventCard', () => {
  it('shows the date block, the name, the type, the place, the time and the places', async () => {
    await renderThemed(<EventCard event={event({ participants_count: 4 })} onPress={noop} />);
    expect(screen.getByTestId('event-card-5-name')).toHaveTextContent('Beach football');
    expect(screen.getByTestId('event-card-5-type')).toHaveTextContent('Sport');
    expect(screen.getByTestId('event-card-5-location')).toHaveTextContent('Sample Beach');
    expect(screen.getByTestId('event-card-5-when')).toHaveTextContent('Sat 14 Mar, 14:00 to 16:00');
    expect(screen.getByText('4 of 10 places taken')).toBeTruthy();
    expect(within(screen.getByTestId('event-card-5-date', { includeHiddenElements: true })).getByText('14', { includeHiddenElements: true })).toBeTruthy();
  });

  it('is one button of at least 84 points that opens the event', async () => {
    const onPress = jest.fn();
    await renderThemed(<EventCard event={event()} onPress={onPress} />);
    const card = screen.getByTestId('event-card-5');
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityHint).toBe('Opens the event');
    expect(StyleSheet.flatten(card.props.style).minHeight).toBeGreaterThanOrEqual(84);
    await fireEvent.press(card);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('leaves out the type and the place when the event has none', async () => {
    await renderThemed(<EventCard event={event({ type: null, location: null })} onPress={noop} />);
    expect(screen.queryByTestId('event-card-5-type')).toBeNull();
    expect(screen.queryByTestId('event-card-5-location')).toBeNull();
  });

  it('shows a calendar icon, not a number, when the date cannot be read', async () => {
    await renderThemed(<EventCard event={event({ starts_at: null, ends_at: null })} onPress={noop} />);
    expect(screen.getByTestId('event-card-5-when')).toHaveTextContent('Date to be confirmed');
    expect(screen.getByTestId('icon-cal', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows no pill for an open event the person is not on', async () => {
    await renderThemed(<EventCard event={event()} onPress={noop} />);
    expect(screen.queryByTestId('event-card-5-pills')).toBeNull();
  });

  it.each([
    ['Joined', { joined: true }, 'event-card-5-pills-joined'],
    ['Team event', { mode: 'team' }, 'event-card-5-pills-team'],
    ['Full', { max_participants: 2, participants_count: 2 }, 'event-card-5-pills-full'],
    ['Ended', { starts_at: PAST_START, ends_at: PAST_END }, 'event-card-5-pills-ended'],
    ['Closed', { status: 'closed' }, 'event-card-5-pills-closed'],
  ])('shows "%s" as an icon and a word', async (word, overrides, testID) => {
    await renderThemed(<EventCard event={event(overrides)} onPress={noop} />);
    const pill = screen.getByTestId(testID);
    expect(within(pill).getByText(word)).toBeTruthy();
    expect(within(pill).getByTestId(/^icon-/, { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows "Waiting to send" while a write is on its way', async () => {
    await renderThemed(<EventCard event={event()} pending="join" onPress={noop} />);
    expect(within(screen.getByTestId('event-card-5-pills-pending')).getByText('Waiting to send')).toBeTruthy();
  });

  it('shows "Ended" and not "Full" or "Closed" for an event that is over and full and closed', async () => {
    await renderThemed(<EventCard event={event({ starts_at: PAST_START, ends_at: PAST_END, status: 'closed', max_participants: 2, participants_count: 2 })} onPress={noop} />);
    expect(screen.getByTestId('event-card-5-pills-ended')).toBeTruthy();
    expect(screen.queryByTestId('event-card-5-pills-closed')).toBeNull();
    expect(screen.queryByTestId('event-card-5-pills-full')).toBeNull();
  });

  it('reads the card as one sentence with the statuses at the end', () => {
    expect(cardLabel(event({ joined: true, mode: 'team' }))).toBe('Beach football, Sport, Sat 14 Mar, 14:00 to 16:00, Sample Beach, 2 of 10 places taken, Joined, Team event');
    expect(cardLabel(event({ status: 'closed' }), 'leave')).toBe('Beach football, Sport, Sat 14 Mar, 14:00 to 16:00, Sample Beach, 2 of 10 places taken, Closed, Waiting to send');
    expect(cardLabel(event({ max_participants: 2 }))).toContain(', Full');
    expect(cardLabel(event({ starts_at: PAST_START, ends_at: PAST_END }))).toContain(', Ended');
  });

  it.each(['light', 'dark'] as const)('draws in the %s scheme', async (scheme) => {
    await renderThemed(<EventCard event={event({ joined: true, mode: 'team' })} onPress={noop} />, { scheme });
    expect(screen.getByTestId('event-card-5')).toBeTruthy();
  });
});

describe('EventPills and SeatsBar', () => {
  it('draws nothing when no status applies', async () => {
    await renderThemed(<EventPills event={event()} />);
    expect(screen.queryByTestId('event-pills')).toBeNull();
  });

  it('shows the words of the places, and "8 places left" when asked', async () => {
    await renderThemed(<SeatsBar event={event({ participants_count: 2 })} showLeft />);
    expect(screen.getByTestId('seats-bar-text')).toHaveTextContent('2 of 10 places taken');
    expect(screen.getByTestId('seats-bar-left')).toHaveTextContent('8 places left');
    expect(screen.getByTestId('seats-bar-bar').props.accessibilityValue).toMatchObject({ now: 20, text: '2 of 10 places taken' });
  });

  it('shows "No places left" on a full event', async () => {
    await renderThemed(<SeatsBar event={event({ max_participants: 2, participants_count: 2 })} showLeft />);
    expect(screen.getByTestId('seats-bar-left')).toHaveTextContent('No places left');
  });
});

describe('TeamCard', () => {
  const team = (overrides = {}) =>
    parseTeam({
      id: 11,
      number: 1,
      name: 'Reef Sharks',
      leader: person(2),
      members: [
        { person: person(2), role: 'leader' },
        { person: person(3), role: 'member' },
      ],
      member_count: 2,
      capacity: 3,
      is_full: false,
      ...overrides,
    })!;

  it('shows the name, the leader, the member bar and the members', async () => {
    await renderThemed(<TeamCard team={team()} canJoin={false} onJoin={noop} />);
    expect(screen.getByTestId('team-card-11-name')).toHaveTextContent('Reef Sharks');
    expect(screen.getByTestId('team-card-11-leader')).toHaveTextContent('Led by Sample Person 2');
    expect(screen.getByTestId('team-card-11-count')).toHaveTextContent('2 of 3');
    expect(screen.getByTestId('team-card-11-bar').props.accessibilityValue).toMatchObject({ now: 67, text: '2 of 3 places taken' });
    expect(screen.getAllByTestId('team-card-11-member')).toHaveLength(2);
  });

  it('has "Join this team" only when it can be joined and the team has a place', async () => {
    const onJoin = jest.fn();
    await renderThemed(<TeamCard team={team()} canJoin onJoin={onJoin} />);
    const button = screen.getByTestId('team-card-11-join');
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(button);
    expect(onJoin).toHaveBeenCalledWith(expect.objectContaining({ id: 11 }));
  });

  it('has no button when the person may not join, or the team is full', async () => {
    await renderThemed(<TeamCard team={team()} canJoin={false} onJoin={noop} />);
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
  });

  it('says "Full" instead, and has no button, for a full team', async () => {
    await renderThemed(<TeamCard team={team({ member_count: 3, is_full: true })} canJoin onJoin={noop} />);
    expect(within(screen.getByTestId('team-card-11-full')).getByText('Full')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-join')).toBeNull();
  });

  it('says "Your team" for the team the person is on, in place of "Full"', async () => {
    await renderThemed(<TeamCard team={team({ member_count: 3, is_full: true })} mine canJoin={false} onJoin={noop} />);
    expect(within(screen.getByTestId('team-card-11-mine')).getByText('Your team')).toBeTruthy();
    expect(screen.queryByTestId('team-card-11-full')).toBeNull();
  });

  it('shows a loading button while a join is being sent', async () => {
    await renderThemed(<TeamCard team={team()} canJoin joining onJoin={noop} />);
    expect(screen.getByTestId('team-card-11-join').props.accessibilityState).toMatchObject({ busy: true });
  });
});

describe('JoinButton', () => {
  const join = jest.fn();
  const leave = jest.fn();
  const choose = jest.fn();
  const view = (overrides = {}, teamName?: string | null) =>
    renderThemed(<JoinButton event={event(overrides)} teamName={teamName} onJoin={join} onLeave={leave} onChooseTeam={choose} />);

  beforeEach(() => {
    join.mockClear();
    leave.mockClear();
    choose.mockClear();
  });

  it('is "Join this event" for an individual event that can be joined', async () => {
    await view();
    await fireEvent.press(screen.getByRole('button', { name: 'Join this event' }));
    expect(join).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('event-join-leave')).toBeNull();
  });

  it('is "Leave this event" for a person who is on an individual event', async () => {
    await view({ joined: true, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } });
    await fireEvent.press(screen.getByRole('button', { name: 'Leave this event' }));
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['This event has ended.', { starts_at: PAST_START, ends_at: PAST_END }],
    ['This event is closed.', { status: 'closed' }],
    ['This event is full.', { max_participants: 2, participants_count: 2, seats_left: 0 }],
  ])('says "%s" when the event cannot be joined', async (sentence, overrides) => {
    await view({ ...overrides, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } });
    expect(screen.getByTestId('event-join-reason')).toHaveTextContent(sentence);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws nothing for a person who is on the event and cannot leave an individual event', async () => {
    await view({ joined: true, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } });
    expect(screen.queryByTestId('event-join-blocked')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is "Choose a team" for a team event, never "Join this event"', async () => {
    await renderThemed(<JoinButton event={teamEv()} onJoin={join} onLeave={leave} onChooseTeam={choose} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Choose a team' }));
    expect(choose).toHaveBeenCalledTimes(1);
    expect(join).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Join this event' })).toBeNull();
  });

  it('shows the team and Leave to a member of a team', async () => {
    const member = teamEv({ joined: true, my_team_id: 11, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } });
    await renderThemed(<JoinButton event={member} teamName="Reef Sharks" onJoin={join} onLeave={leave} onChooseTeam={choose} />);
    expect(screen.getByTestId('event-join-team-name')).toHaveTextContent("You're on Reef Sharks");
    await fireEvent.press(screen.getByRole('button', { name: 'Leave this event' }));
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('says "Team leaders cannot leave their team." to a leader, with no Leave button', async () => {
    const leader = teamEv({ joined: true, my_team_id: 11, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } });
    await renderThemed(<JoinButton event={leader} teamName="Reef Sharks" onJoin={join} onLeave={leave} onChooseTeam={choose} />);
    expect(screen.getByTestId('event-join-leader')).toHaveTextContent('Team leaders cannot leave their team.');
    expect(screen.queryByRole('button', { name: 'Leave this event' })).toBeNull();
  });

  it('names no team when it does not know which one', async () => {
    const member = teamEv({ joined: true, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } });
    await renderThemed(<JoinButton event={member} onJoin={join} onLeave={leave} onChooseTeam={choose} />);
    expect(screen.getByTestId('event-join-team-name')).toHaveTextContent("You're on a team");
  });

  it('says the teams are final when HR filled them in', async () => {
    const state = teamEvent({ id: 5, can: { join: false, leave: false, manage: false, broadcast: false, delete: false } });
    state.event.team = { count: 2, players_per_team: 3, join_mode: 'prefill' };
    await renderThemed(<JoinButton event={parseEvent(state.event)!} onJoin={join} onLeave={leave} onChooseTeam={choose} />);
    expect(screen.getByTestId('event-join-reason')).toHaveTextContent('The teams for this event are final.');
  });
});
