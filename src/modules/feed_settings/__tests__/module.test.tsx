import { screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';

import { createRegistry } from '@/lib/modules';

import GoogleReviewsRoute from '@/app/m/feed_settings/google-reviews';
import FeedSettingsRoute from '@/app/m/feed_settings/index';
import InstagramRoute from '@/app/m/feed_settings/instagram';
import ReactionsRoute from '@/app/m/feed_settings/reactions';
import SourceRoute from '@/app/m/feed_settings/[source]';

import manifest from '../module';
import { blockKey, feedSettingsKeys, googleReviewsKey, instagramStatsKey } from '../keys';
import { renderFeedScreen } from '../testing/render';

jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router'), useLocalSearchParams: jest.fn() }));

describe('the manifest', () => {
  it('is the Feed settings module of the admin group, with a route and no launcher tile', () => {
    expect(manifest).toMatchObject({
      id: 'feed_settings',
      title: 'Feed settings',
      group: 'admin',
      entry: '/m/feed_settings',
      menuCap: 'feed_settings.menu',
    });
    const registry = createRegistry([manifest]);
    expect(registry.issues).toEqual([]);
    expect(registry.has('feed_settings')).toBe(true);
    // The server never grants feed_settings.menu, and access alone shows no tile.
    expect(registry.visibleModules(['feed_settings.access', 'settings.access', 'settings.menu'])).toEqual([]);
  });

  it('turns the website path of the page into the app route', () => {
    const registry = createRegistry([manifest]);
    expect(registry.resolveWebUrl('/admin/feed-settings')).toBe('/m/feed_settings');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/admin/feed-settings')).toBe('/m/feed_settings');
    expect(registry.resolveWebUrl('/admin/feed-settings/')).toBe('/m/feed_settings');
  });

  it('refreshes every query of the module when a notice for it arrives', () => {
    const registry = createRegistry([manifest]);
    const keys = registry.noticeKeys({ module: 'feed_settings', entity: 'config', id: null, action: 'updated', version: 1 });
    expect(keys).toEqual([['feed_settings']]);
  });

  it('starts every query key with the module id', () => {
    for (const key of [feedSettingsKeys.all(), blockKey(), instagramStatsKey(), googleReviewsKey()]) {
      expect(key[0]).toBe('feed_settings');
    }
  });
});

describe('what the module keeps on disk', () => {
  it('keeps all three queries off it (meta.persist false)', async () => {
    const app = await renderFeedScreen(<InstagramRoute />);
    await screen.findByText('Posts stored');
    await screen.findByText('24');

    const cache = app.client.getQueryCache();
    expect(cache.find({ queryKey: blockKey() })?.meta).toEqual({ persist: false });
    expect(cache.find({ queryKey: instagramStatsKey() })?.meta).toEqual({ persist: false });
    for (const query of cache.getAll()) {
      if (query.queryKey[0] === 'feed_settings') expect(query.meta).toEqual({ persist: false });
    }
  });
});

describe('the route files only render their screen', () => {
  beforeEach(() => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
  });

  it('/m/feed_settings is the overview', async () => {
    await renderFeedScreen(<FeedSettingsRoute />);
    expect(await screen.findByText('REVIEW SOURCES')).toBeTruthy();
  });

  it('/m/feed_settings/reactions is Reactions', async () => {
    await renderFeedScreen(<ReactionsRoute />);
    expect(await screen.findByRole('switch', { name: 'Reactions' })).toBeTruthy();
  });

  it('/m/feed_settings/instagram is Instagram', async () => {
    await renderFeedScreen(<InstagramRoute />);
    expect(await screen.findByLabelText('New access token')).toBeTruthy();
  });

  it('/m/feed_settings/google-reviews is the scraper', async () => {
    await renderFeedScreen(<GoogleReviewsRoute />);
    expect(await screen.findByRole('button', { name: 'New import token' })).toBeTruthy();
  });

  it('/m/feed_settings/[source] reads the name from the address', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ source: 'plyx' });
    await renderFeedScreen(<SourceRoute />);
    expect(await screen.findByRole('switch', { name: 'Show Plyx in the feed' })).toBeTruthy();
  });

  it('/m/feed_settings/[source] takes the first name when the address gives a list', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ source: ['imgbb', 'plyx'] });
    await renderFeedScreen(<SourceRoute />);
    expect(await screen.findByRole('button', { name: 'Test connection' })).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });
});
