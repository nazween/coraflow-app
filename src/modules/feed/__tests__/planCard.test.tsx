/**
 * The designed card of a trip, an event and an activity (X-APP-06): the date tile, the title, the facts, the seats and their bar, the
 * faces of the people going, the state of joining and the row that opens the module; with and without `details`.
 */
import { StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { renderWithApp } from '@/testing';
import { SCHEMES, renderThemed } from '@/ui/primitives/testing';
import { lightColors } from '@/ui/theme';

import { FeedCard } from '../components/FeedCard';
import { PlanCard } from '../components/PlanCard';
import type { CardExtras } from '../components/types';
import manifest from '../module';
import type { FeedItem, FeedPlanDetails } from '../types';
import { FEED_CAPS, linkCard, planCard, sailor } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const HIDDEN = { includeHiddenElements: true } as const;
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

async function show(item: FeedItem, extras: CardExtras & { installed?: string[]; onToggleHeart?: jest.Mock; fullText?: boolean } = {}) {
  const { installed = ['trip', 'event', 'activity'], onToggleHeart = jest.fn(), ...rest } = extras;
  const app = await renderWithApp(<FeedCard item={item} onToggleHeart={onToggleHeart} {...rest} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, ...installed.map((id) => fakeManifest(id))],
  });
  return { app, onToggleHeart };
}

describe('a trip with details', () => {
  it('shows a date tile with the month and the day, the title, and what it is', async () => {
    await show(planCard(5, 'trip'));

    expect(screen.getByTestId('feed-card-trip_5-date-month', HIDDEN)).toHaveTextContent('DEC');
    expect(screen.getByTestId('feed-card-trip_5-date-day', HIDDEN)).toHaveTextContent('3');
    expect(screen.getByTestId('feed-card-trip_5-title')).toHaveTextContent('Test trip 05');
    expect(within(screen.getByTestId('feed-card-trip_5-kind')).getByText('Trip')).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-trip_5-kind')).getByTestId('icon-boat', HIDDEN)).toBeTruthy();
  });

  it('uses the name from the details, then the title of the entry', async () => {
    await show(planCard(5, 'trip', { name: 'Test island hop' }));
    expect(screen.getByTestId('feed-card-trip_5-title')).toHaveTextContent('Test island hop');

    await show(planCard(6, 'trip', { name: null }));
    expect(screen.getByTestId('feed-card-trip_6-title')).toHaveTextContent('Test trip 06');
  });

  it('shows when, where and who it is for, one fact a line with an icon', async () => {
    await show(planCard(5, 'trip'));

    const when = screen.getByTestId('feed-card-trip_5-when');
    expect(within(when).getByText('Departs 08:30 · Returns 17:05')).toBeTruthy();
    expect(within(when).getByTestId('icon-clock', HIDDEN)).toBeTruthy();
    const where = screen.getByTestId('feed-card-trip_5-where');
    expect(within(where).getByText('Resort jetty')).toBeTruthy();
    expect(within(where).getByTestId('icon-map', HIDDEN)).toBeTruthy();
    const audience = screen.getByTestId('feed-card-trip_5-for');
    expect(within(audience).getByText('For Front Office')).toBeTruthy();
    expect(within(audience).getByTestId('icon-people', HIDDEN)).toBeTruthy();
  });

  it('names the return day when the trip comes back another day, and leaves out a fact it does not have', async () => {
    await show(planCard(5, 'trip', { ends_at: '2026-12-05T10:00:00+05:00', ends_time: '10:00', location: null, department: null }));
    expect(screen.getByTestId('feed-card-trip_5-when')).toHaveTextContent('Departs 08:30 · Returns 5 Dec, 10:00');
    expect(screen.queryByTestId('feed-card-trip_5-where')).toBeNull();
    expect(screen.queryByTestId('feed-card-trip_5-for')).toBeNull();
  });

  it('draws no facts block at all when it has no fact', async () => {
    await show(planCard(5, 'trip', { starts_time: null, ends_at: null, ends_time: null, location: null, department: null }));
    expect(screen.queryByTestId('feed-card-trip_5-facts')).toBeNull();
  });

  // The portal writes a trip's words as the same facts in plain text; the website hides them on a trip it draws from its departure.
  const TRIP_BODY = ['New Trip: Test trip 05', 'Departure: 03-12-2026 at 08:30', 'Return: 03-12-2026 at 17:05', 'Location: Resort jetty'].join('\n');

  it('does not draw the portal’s plain-text block of a trip that has a departure, nor what goes under the words', async () => {
    const renderBelowText = jest.fn(() => null);
    await show(planCard(5, 'trip', {}, { text: TRIP_BODY }), { renderBelowText });
    expect(screen.queryByText(/New Trip:/, HIDDEN)).toBeNull();
    expect(screen.queryByTestId('feed-card-trip_5-text', HIDDEN)).toBeNull();
    expect(renderBelowText).not.toHaveBeenCalled();
    expect(screen.getByTestId('feed-card-trip_5-when')).toHaveTextContent(/^Departs 08:30/);
  });

  it('hides it too when the departure is only a label the app cannot read', async () => {
    await show(planCard(5, 'trip', { starts_at: null, starts_label: '31.02.2026 - 0830hrs' }, { text: TRIP_BODY }));
    expect(screen.queryByText(/New Trip:/, HIDDEN)).toBeNull();
  });

  it('keeps the words of a trip with no departure at all', async () => {
    await show(planCard(5, 'trip', { starts_at: null, starts_label: null, starts_time: null }, { text: TRIP_BODY }));
    expect(screen.getByText(/New Trip: Test trip 05/)).toBeTruthy();
  });

  it('still draws that block on the text card of a trip without details', async () => {
    await show(linkCard(5, 'trip', { text: TRIP_BODY }));
    expect(screen.getByText(/New Trip: Test trip 05/)).toBeTruthy();
  });

  it.each(['event', 'activity'] as const)('keeps the words of an %s, and what goes under them', async (type) => {
    const renderBelowText = jest.fn(() => null);
    await show(planCard(5, type), { renderBelowText });
    expect(screen.getByText(`Text of test ${type} 05.`)).toBeTruthy();
    expect(renderBelowText).toHaveBeenCalledWith(expect.objectContaining({ key: `${type}_5` }));
  });
});

describe('seats', () => {
  it('says "12 of 20 places" with the places left and a slim bar 60 per cent full', async () => {
    await show(planCard(5, 'trip'));

    expect(screen.getByTestId('feed-card-trip_5-seats-text', HIDDEN)).toHaveTextContent('12 of 20 places');
    expect(screen.getByTestId('feed-card-trip_5-seats-left', HIDDEN)).toHaveTextContent('8 left');
    const bar = screen.getByTestId('feed-card-trip_5-seats-bar', HIDDEN);
    expect(bar).toHaveProp('accessibilityRole', 'progressbar');
    expect(bar).toHaveProp('accessibilityValue', expect.objectContaining({ now: 60, text: '12 of 20 places, 8 left' }));
    expect(flat(bar.props.style).height).toBe(6);
  });

  it('is read once, as the bar: the written line is hidden from a screen reader', async () => {
    await show(planCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-seats-line', HIDDEN)).toHaveProp('accessibilityElementsHidden', true);
  });

  it('says "Full" for a trip with no place left, and the bar is full', async () => {
    await show(planCard(5, 'trip', { joined: 20, seats_left: 0 }));
    expect(screen.getByTestId('feed-card-trip_5-seats-left', HIDDEN)).toHaveTextContent('Full');
    expect(screen.getByTestId('feed-card-trip_5-seats-bar', HIDDEN)).toHaveProp('accessibilityValue', expect.objectContaining({ now: 100 }));
  });

  it('counts people when there is no limit, with no bar and nothing hidden', async () => {
    await show(planCard(5, 'event', { capacity: null, seats_left: null, joined: 3 }));
    expect(screen.getByTestId('feed-card-event_5-seats-text', HIDDEN)).toHaveTextContent('3 going');
    expect(screen.queryByTestId('feed-card-event_5-seats-bar')).toBeNull();
    expect(screen.queryByTestId('feed-card-event_5-seats-left')).toBeNull();
  });

  it('draws no seats for an activity, which has no join', async () => {
    await show(planCard(5, 'activity', { capacity: null, joined: null, seats_left: null, participants: [] }));
    expect(screen.queryByTestId('feed-card-activity_5-seats')).toBeNull();
  });
});

describe('the people going', () => {
  it('stacks the faces and says who is going in one sentence', async () => {
    await show(planCard(5, 'trip', { participants: [sailor(1), sailor(2), sailor(3)], joined: 3 }));
    const stack = screen.getByTestId('feed-card-trip_5-going');
    expect(stack).toHaveProp('accessible', true);
    expect(stack).toHaveProp('accessibilityLabel', 'Going: Test Sailor 01, Test Sailor 02 and Test Sailor 03');
    expect(screen.getAllByTestId(/^feed-card-trip_5-going-\d$/, HIDDEN)).toHaveLength(3);
    expect(screen.queryByTestId('feed-card-trip_5-going-more', HIDDEN)).toBeNull();
  });

  it('shows five faces and "+3" for the other three', async () => {
    const people = Array.from({ length: 8 }, (_, index) => sailor(index + 1));
    await show(planCard(5, 'trip', { participants: people, joined: 8 }));
    expect(screen.getAllByTestId(/^feed-card-trip_5-going-\d$/, HIDDEN)).toHaveLength(5);
    expect(within(screen.getByTestId('feed-card-trip_5-going-more')).getByText('+3')).toBeTruthy();
    expect(screen.getByTestId('feed-card-trip_5-going')).toHaveProp(
      'accessibilityLabel',
      'Going: Test Sailor 01, Test Sailor 02, Test Sailor 03, Test Sailor 04, Test Sailor 05 and 3 more',
    );
  });

  it('shows a photo when a person has one, and initials when not', async () => {
    await show(planCard(5, 'trip', { participants: [sailor(1, { avatar_url: 'https://example.test/s1.jpg' }), sailor(2)] }));
    expect(within(screen.getByTestId('feed-card-trip_5-going-0', HIDDEN)).getByTestId('mock-image', HIDDEN)).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-trip_5-going-1', HIDDEN)).getByText('T0', HIDDEN)).toBeTruthy();
  });

  it('draws no stack with nobody on the list', async () => {
    await show(planCard(5, 'trip', { participants: [] }));
    expect(screen.queryByTestId('feed-card-trip_5-going')).toBeNull();
  });
});

describe('Join, Joined and Full', () => {
  const join = (state: Partial<NonNullable<FeedItem['join']>>) => ({
    join: { joinable: true, joined: false, full: false, current: 12, max: 20, participants: [], ...state },
  });

  it('offers "Open to join" with an arrow while a place can be taken, and opens the trip with a light haptic', async () => {
    const { app } = await show(planCard(5, 'trip', {}, join({})));
    const button = screen.getByRole('button', { name: 'Open to join, Test trip 05' });
    expect(within(button).getByText('Open to join')).toBeTruthy();
    expect(within(button).getByTestId('icon-arrow-r', HIDDEN)).toBeTruthy();
    expect(within(button).queryByTestId('icon-plus', HIDDEN)).toBeNull();
    expect(button).toHaveProp('accessibilityHint', 'Opens the trip, where you can join');

    await fireEvent.press(button);
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/5');
  });

  it('makes the Open to join button a 44 pt target with coral-to-pink fill and black ink', async () => {
    await show(planCard(5, 'trip', {}, join({})));
    const button = screen.getByTestId('feed-card-trip_5-join');
    expect(flat(button.props.style)).toMatchObject({ minHeight: 44 });
    expect(within(button).getByText('Open to join')).toHaveStyle({ color: lightColors.onCoral });
  });

  it('says "Joined" with a tick for a trip the person is on, and no Join button', async () => {
    await show(planCard(5, 'trip', {}, join({ joined: true })));
    const pill = screen.getByTestId('feed-card-trip_5-joined');
    expect(within(pill).getByText('Joined')).toBeTruthy();
    expect(within(pill).getByTestId('icon-check', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('feed-card-trip_5-join')).toBeNull();
  });

  it('says "Full" with an icon and the word, and no Join button', async () => {
    await show(planCard(5, 'trip', {}, join({ joinable: false, full: true, current: 20 })));
    expect(within(screen.getByTestId('feed-card-trip_5-full')).getByText('Full')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-trip_5-join')).toBeNull();
  });

  it('shows no state when the trip cannot be joined and is not full, and none for an activity', async () => {
    await show(planCard(5, 'trip', {}, join({ joinable: false })));
    expect(screen.queryByTestId('feed-card-trip_5-join')).toBeNull();
    expect(screen.queryByTestId('feed-card-trip_5-full')).toBeNull();
    expect(screen.queryByTestId('feed-card-trip_5-joined')).toBeNull();

    await show(planCard(6, 'activity'));
    expect(screen.queryByTestId('feed-card-activity_6-join')).toBeNull();
  });

  it('has no Join button when the module is not installed in this build, since there is nowhere to go', async () => {
    await show(planCard(5, 'trip', {}, join({})), { installed: ['event'] });
    expect(screen.getByTestId('feed-card-trip_5-title')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-trip_5-join')).toBeNull();
    expect(screen.queryByTestId('feed-card-trip_5-link')).toBeNull();
  });
});

describe('the link row and the heart', () => {
  it.each([
    ['trip', 'See the trip', '/m/trip/5'],
    ['event', 'See the event', '/m/event/5'],
    ['activity', 'See the activity', '/m/activity'],
  ] as const)('opens a %s in its own module from the "%s" row', async (type, name, route) => {
    const { app } = await show(planCard(5, type));
    await fireEvent.press(screen.getByRole('link', { name }));
    expect(app.router?.push).toHaveBeenCalledWith(route);
  });

  it('keeps the heart and hands its press to the screen', async () => {
    const item = planCard(5, 'trip', {}, { reactions: { enabled: true, count: 4, reacted: false } });
    const { onToggleHeart } = await show(item);
    expect(screen.getByTestId('feed-card-trip_5-heart-count', HIDDEN)).toHaveTextContent('4');
    await fireEvent.press(screen.getByTestId('feed-card-trip_5-heart'));
    expect(onToggleHeart).toHaveBeenCalledWith(item);
  });

  it('draws no heart when hearts are off', async () => {
    await show(planCard(5, 'trip', {}, { reactions: { enabled: false, count: 0, reacted: false } }));
    expect(screen.queryByTestId('feed-card-trip_5-heart')).toBeNull();
  });

  it('draws no empty footer row when there is neither a heart nor a state of joining', async () => {
    await show(planCard(5, 'activity', {}, { reactions: { enabled: false, count: 0, reacted: false } }));
    expect(screen.queryByTestId('feed-card-activity_5-footer', HIDDEN)).toBeNull();

    await show(planCard(6, 'trip', {}, { reactions: { enabled: false, count: 0, reacted: false } }));
    expect(screen.getByTestId('feed-card-trip_6-footer')).toBeTruthy();
    expect(screen.getByTestId('feed-card-trip_6-join')).toBeTruthy();
  });

  it('shows the Pinned pill on a pinned trip', async () => {
    await show(planCard(5, 'trip', {}, { is_pinned: true }));
    expect(within(screen.getByTestId('feed-card-trip_5-pinned')).getByText('Pinned')).toBeTruthy();
  });
});

describe('an event and an activity', () => {
  it('draws an event with a coral band on its date tile, black ink on it, and its time', async () => {
    await show(planCard(5, 'event', { ends_at: null, ends_time: null }));
    expect(within(screen.getByTestId('feed-card-event_5-kind')).getByText('Event')).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-event_5-kind')).getByTestId('icon-ticket', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-card-event_5-date-month', HIDDEN).parent).toHaveStyle({ backgroundColor: lightColors.coral });
    expect(screen.getByTestId('feed-card-event_5-date-month', HIDDEN)).toHaveStyle({ color: lightColors.onCoral });
    expect(screen.getByTestId('feed-card-event_5-when')).toHaveTextContent('08:30');
  });

  it('draws a trip on a sky band and an activity on a teal band, with white ink', async () => {
    await show(planCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-date-month', HIDDEN).parent).toHaveStyle({ backgroundColor: lightColors.skyInk });
    expect(screen.getByTestId('feed-card-trip_5-date-month', HIDDEN)).toHaveStyle({ color: '#FFFFFF' });
    await show(planCard(6, 'activity', { time_label: '08:00 - 17:00', ends_at: null, location: 'Test lounge', capacity: null, joined: null, seats_left: null, participants: [] }));
    expect(screen.getByTestId('feed-card-activity_6-date-month', HIDDEN).parent).toHaveStyle({ backgroundColor: lightColors.tealInk });
    expect(within(screen.getByTestId('feed-card-activity_6-kind')).getByText("Today's activity")).toBeTruthy();
    expect(screen.getByTestId('feed-card-activity_6-when')).toHaveTextContent('08:00 – 17:00');
    expect(screen.getByTestId('feed-card-activity_6-where')).toHaveTextContent('Test lounge');
  });

  it('says "All day" for an activity that lasts all day', async () => {
    await show(planCard(6, 'activity', { time_label: 'All Day', all_day: true }));
    expect(screen.getByTestId('feed-card-activity_6-when')).toHaveTextContent('All day');
  });
});

describe('a card with no date it can read', () => {
  it('shows the kind’s icon on the tile instead of a month and a day, and the label of the date as its time', async () => {
    await show(planCard(5, 'trip', { starts_at: null, starts_time: null, ends_at: null, ends_time: null, starts_label: '31.02.2026 - 0830hrs' }));
    expect(screen.queryByTestId('feed-card-trip_5-date-month')).toBeNull();
    expect(within(screen.getByTestId('feed-card-trip_5-date', HIDDEN)).getByTestId('icon-boat', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-card-trip_5-when')).toHaveTextContent('31.02.2026 – 0830hrs');
  });
});

describe('what a screen reader hears', () => {
  it('reads the header as one line: what it is, the title and the date', async () => {
    await show(planCard(5, 'trip', {}, { published_at: null }));
    const header = screen.getByTestId('feed-card-trip_5-header');
    expect(header).toHaveProp('accessible', true);
    expect(header).toHaveProp('accessibilityLabel', 'Trip, Test trip 05, Thu, 3 Dec');
  });

  it('says the age of the post as "posted ..." so it does not run into the date', async () => {
    await show(planCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-header').props.accessibilityLabel).toMatch(/^Trip, Test trip 05, Thu, 3 Dec, posted .+$/);
  });

  it('adds Pinned to the header line of a pinned card', async () => {
    await show(planCard(5, 'trip', {}, { published_at: null, is_pinned: true }));
    expect(screen.getByTestId('feed-card-trip_5-header')).toHaveProp('accessibilityLabel', 'Trip, Pinned, Test trip 05, Thu, 3 Dec');
  });

  it('reads each fact with its name', async () => {
    await show(planCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-when')).toHaveProp('accessibilityLabel', 'Time, Departs 08:30 · Returns 17:05');
    expect(screen.getByTestId('feed-card-trip_5-where')).toHaveProp('accessibilityLabel', 'Location, Resort jetty');
    expect(screen.getByTestId('feed-card-trip_5-for')).toHaveProp('accessibilityLabel', 'For Front Office');
  });

  it('hides the date tile, which the header already said', async () => {
    await show(planCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-date', HIDDEN)).toHaveProp('accessibilityElementsHidden', true);
  });

  it('lets a long title and long facts wrap: no fixed heights, and text that grows with the text size', async () => {
    const long = 'Test sandbank picnic with a very long name that has to wrap over several lines';
    await show(planCard(5, 'trip', { name: long, location: 'A very long departure point name that wraps too' }));
    const title = screen.getByTestId('feed-card-trip_5-title');
    expect(title.props.numberOfLines).toBeUndefined();
    expect(title.props.allowFontScaling).toBe(true);
    expect(flat(screen.getByTestId('feed-card-trip_5-header').props.style).height).toBeUndefined();
    expect(flat(screen.getByTestId('feed-card-trip_5-where').props.style).height).toBeUndefined();
  });
});

describe('an entry without usable details', () => {
  it('keeps the text card it always had, with "4 of 10 going" and no date tile', async () => {
    await show(linkCard(5, 'trip'));
    expect(screen.getByTestId('feed-card-trip_5-going')).toHaveTextContent('4 of 10 going');
    expect(screen.queryByTestId('feed-card-trip_5-date', HIDDEN)).toBeNull();
    expect(screen.getByRole('link', { name: 'See the trip' })).toBeTruthy();
  });

  it('keeps it for a card whose details were dropped by the schema', async () => {
    const item = planCard(5, 'trip');
    delete item.details;
    await show(item);
    expect(screen.getByText('Test trip 05')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-trip_5-seats')).toBeNull();
  });
});

describe.each(SCHEMES)('the colours, in the %s scheme', (scheme, colors) => {
  it.each([
    ['trip', 'skyInk', 'skyTint'],
    ['event', 'coral', 'coralTint'],
    ['activity', 'tealInk', 'tealTint'],
  ] as const)('draws a %s date tile from the scheme’s %s band on its %s wash', async (type, band, tint) => {
    const item = planCard(5, type);
    await renderThemed(<PlanCard item={item} details={item.details as FeedPlanDetails} onToggleHeart={jest.fn()} />, { scheme });
    const month = screen.getByTestId(`feed-card-${type}_5-date-month`, HIDDEN);
    expect(month.parent).toHaveStyle({ backgroundColor: colors[band] });
    expect(screen.getByTestId(`feed-card-${type}_5-date`, HIDDEN)).toHaveStyle({ backgroundColor: colors[tint] });
    // The ink on the band is the one documented for that fill: black on coral, the scheme’s solid ink on the others.
    expect(month).toHaveStyle({ color: type === 'event' ? colors.onCoral : scheme === 'light' ? '#FFFFFF' : colors.bg });
  });
});
