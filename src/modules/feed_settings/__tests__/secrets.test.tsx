/**
 * Decision D12 from the app side: no screen ever shows a stored key, token or password. The portal sends only
 * `*_configured` booleans, and these tests also feed the screens an answer that WRONGLY carries secrets, to prove the
 * schemas drop them before anything is drawn. A request never carries a stored value either: a key leaves the phone only
 * when the person typed it.
 */
import { screen } from '@testing-library/react-native';
import React from 'react';

import { InstagramScreen } from '../screens/InstagramScreen';
import { FeedSettingsScreen } from '../screens/FeedSettingsScreen';
import { GoogleReviewsScreen } from '../screens/GoogleReviewsScreen';
import { SourceScreen } from '../screens/SourceScreen';
import { BASE, rawSettings } from '../testing/fakeFeedSettings';
import { ok } from '@/testing';
import { renderFeedScreen } from '../testing/render';

const MARKER = 'marker-secret-leak';

/** An answer a careless server might send: a secret next to every `*_configured` flag. */
function leakyBlock() {
  const raw = rawSettings() as unknown as Record<string, any>;
  raw.sources.tripadvisor.api_key = MARKER;
  raw.sources.plyx.api_key = MARKER;
  raw.sources.booking.api_key = MARKER;
  raw.sources.google_places.api_key = MARKER;
  raw.imgbb.api_key = MARKER;
  raw.instagram.access_token = MARKER;
  raw.google_reviews.token = MARKER;
  raw.google_reviews.import_token = MARKER;
  return raw;
}

type Ready = { text: string } | { label: string };

const screens: [string, React.ReactElement, Ready][] = [
  ['the overview', <FeedSettingsScreen key="a" />, { text: 'REVIEW SOURCES' }],
  ['TripAdvisor', <SourceScreen key="b" slug="tripadvisor" />, { label: 'API key' }],
  ['Plyx', <SourceScreen key="c" slug="plyx" />, { label: 'API key' }],
  ['Booking.com', <SourceScreen key="d" slug="booking" />, { label: 'API key' }],
  ['Google Places', <SourceScreen key="e" slug="google-places" />, { label: 'API key' }],
  ['imgbb', <SourceScreen key="f" slug="imgbb" />, { label: 'API key' }],
  ['Instagram', <InstagramScreen key="g" />, { label: 'New access token' }],
];

describe.each(screens)('%s', (_name, element, ready) => {
  it('draws no secret, even when the answer carries one', async () => {
    await renderFeedScreen(element, {
      setup: (server) => {
        server.get(BASE, () => ok(leakyBlock()));
      },
    });
    if ('label' in ready) await screen.findByLabelText(ready.label);
    else await screen.findByText(ready.text);

    expect(screen.queryByText(new RegExp(MARKER))).toBeNull();
    expect(screen.queryByDisplayValue(new RegExp(MARKER))).toBeNull();
    // A key field is empty on open whatever the server said.
    for (const input of screen.queryAllByPlaceholderText(/Saved · type to replace|Paste/)) expect(input.props.value).toBe('');
  });
});

describe('the Google Reviews scraper', () => {
  it('draws no token even when its answer carries one', async () => {
    await renderFeedScreen(<GoogleReviewsScreen />, {
      setup: (server) => {
        server.get(`${BASE}/google-reviews`, () => ok({ enabled: true, token_configured: true, token: MARKER, import_token: MARKER }));
      },
    });
    await screen.findByRole('switch', { name: 'Enabled' });
    expect(screen.queryByText(new RegExp(MARKER))).toBeNull();
  });
});
