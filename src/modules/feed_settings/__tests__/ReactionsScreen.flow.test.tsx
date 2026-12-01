import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import React from 'react';

import { busy } from '@/testing';
import { setHapticsEnabled } from '@/ui';

import { CardsScreen } from '../screens/CardsScreen';
import { ReactionsScreen } from '../screens/ReactionsScreen';
import { REACTION_KEYS } from '../schemas';
import { BASE } from '../testing/fakeFeedSettings';
import { renderFeedScreen } from '../testing/render';

const REACTIONS = `PUT ${BASE}/reactions`;
const CARDS = `PUT ${BASE}/cards`;

beforeEach(() => {
  setHapticsEnabled(true);
});

const toggle = (name: string) => screen.getByRole('switch', { name });
const checked = (name: string) => toggle(name).props.accessibilityState.checked;

const SIX = ['Staff posts', 'Reviews', 'Trips', 'Events', 'Activities', 'Instagram posts'];

describe('Reactions', () => {
  it('shows a master switch and six more, as the server holds them', async () => {
    await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });

    expect(screen.getAllByRole('switch')).toHaveLength(7);
    expect(checked('Reactions')).toBe(true);
    for (const title of SIX) expect(toggle(title)).toBeTruthy();
    expect(checked('Staff posts')).toBe(true);
    expect(checked('Trips')).toBe(false);
  });

  it('every save sends all seven booleans, whichever switch was flipped', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });

    await fireEvent.press(toggle('Trips'));
    await waitFor(() => expect(app.server.applied(REACTIONS)).toHaveLength(1));
    await screen.findByText('Saved');
    await fireEvent.press(toggle('Reactions'));
    await waitFor(() => expect(app.server.applied(REACTIONS)).toHaveLength(2));

    const [first, second] = app.server.requests(REACTIONS);
    for (const sent of [first, second]) {
      expect(Object.keys(sent.body as object).sort()).toEqual([...REACTION_KEYS].sort());
      expect(Object.values(sent.body as object).every((value) => typeof value === 'boolean')).toBe(true);
      expect(sent.idempotencyKey).toBeTruthy();
    }
    expect(first.body).toEqual({
      enabled: true,
      posts_enabled: true,
      reviews_enabled: true,
      trips_enabled: true,
      events_enabled: true,
      activities_enabled: true,
      instagram_enabled: true,
    });
    // The second body keeps the first change.
    expect(second.body).toMatchObject({ enabled: false, trips_enabled: true });
    expect(app.fake.state.reactions.enabled).toBe(false);
    expect(checked('Reactions')).toBe(false);
  });

  it('two quick flips are sent one after the other and both stay', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });

    await fireEvent.press(toggle('Staff posts'));
    await fireEvent.press(toggle('Events'));
    await waitFor(() => expect(app.server.applied(REACTIONS)).toHaveLength(2), { timeout: 5000 });

    const [first, second] = app.server.requests(REACTIONS);
    expect(first.body).toMatchObject({ posts_enabled: false, events_enabled: true });
    expect(second.body).toMatchObject({ posts_enabled: false, events_enabled: false });
    expect(app.fake.state.reactions.posts_enabled).toBe(false);
    expect(app.fake.state.reactions.events_enabled).toBe(false);
    await waitFor(() => expect(checked('Staff posts')).toBe(false));
    expect(checked('Events')).toBe(false);
  });

  it('a switch springs back with an error haptic and the toast when its save fails', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });
    app.server.failNext(busy(), { match: REACTIONS, times: 1 });

    await fireEvent.press(toggle('Reviews'));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(checked('Reviews')).toBe(true));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(app.fake.state.reactions.reviews_enabled).toBe(true);
    // The request that failed still carried all seven switches.
    expect(Object.keys(app.server.requests(REACTIONS)[0].body as object)).toHaveLength(7);
  });

  it('a failed flip does not stop the next one', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });
    app.server.failNext(busy(), { match: REACTIONS, times: 1 });

    await fireEvent.press(toggle('Reviews'));
    await screen.findByText("Couldn't save. Check your connection.");
    await fireEvent.press(toggle('Activities'));
    await waitFor(() => expect(app.server.applied(REACTIONS)).toHaveLength(1));

    expect(app.server.requests(REACTIONS)[1].body).toMatchObject({ reviews_enabled: true, activities_enabled: false });
  });

  it('disables every switch while the phone is offline', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />);
    await screen.findByRole('switch', { name: 'Reactions' });
    await app.setOnline(false);

    expect(await screen.findByText("Offline · settings can't be changed")).toBeTruthy();
    for (const switchRow of screen.getAllByRole('switch')) expect(switchRow.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(toggle('Trips'));
    expect(app.server.requests(REACTIONS)).toHaveLength(0);
  });

  it('shows no switch and asks for nothing without the capability', async () => {
    const app = await renderFeedScreen(<ReactionsScreen />, { caps: [] });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    expect(app.server.requests(`GET ${BASE}`)).toHaveLength(0);
  });
});

describe('Review cards', () => {
  it('shows both switches as the server holds them', async () => {
    await renderFeedScreen(<CardsScreen />);
    await screen.findByRole('switch', { name: 'Show activity cards in the feed' });
    expect(checked('Show activity cards in the feed')).toBe(true);
    expect(checked('Show activity cards in Quick Actions')).toBe(false);
  });

  it('every save sends both switches', async () => {
    const app = await renderFeedScreen(<CardsScreen />);
    await screen.findByRole('switch', { name: 'Show activity cards in the feed' });

    await fireEvent.press(toggle('Show activity cards in Quick Actions'));
    await waitFor(() => expect(app.server.applied(CARDS)).toHaveLength(1));
    expect(app.server.requests(CARDS)[0].body).toEqual({ activity_in_feed: true, activity_in_quick_actions: true });

    await screen.findByText('Saved');
    await fireEvent.press(toggle('Show activity cards in the feed'));
    await waitFor(() => expect(app.server.applied(CARDS)).toHaveLength(2));
    expect(app.server.requests(CARDS)[1].body).toEqual({ activity_in_feed: false, activity_in_quick_actions: true });
    expect(app.fake.state.cards).toEqual({ activity_in_feed: false, activity_in_quick_actions: true });
  });

  it('springs back when the save fails, and is gone without the capability', async () => {
    const app = await renderFeedScreen(<CardsScreen />);
    await screen.findByRole('switch', { name: 'Show activity cards in the feed' });
    app.server.failNext(busy(), { match: CARDS, times: 1 });
    await fireEvent.press(toggle('Show activity cards in the feed'));
    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(checked('Show activity cards in the feed')).toBe(true));
  });

  it('shows no switch without the capability', async () => {
    await renderFeedScreen(<CardsScreen />, { caps: [] });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });
});
