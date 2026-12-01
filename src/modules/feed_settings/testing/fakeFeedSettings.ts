/**
 * A stateful fake of the feed settings endpoints for this module's tests. It answers like the portal's D-BE-07: every PUT
 * answers the fresh block of its part, an empty key keeps the stored one, a partial switch set is a 422, and no answer
 * ever holds a key. The keys it "stores" are kept in `secrets`, so a test can prove that one reached the server and that
 * no answer or screen gave it back.
 *
 * Only tests import this file.
 */
import { ok, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

export const BASE = '/admin/feed-settings';

export interface RawSettings {
  sources: {
    tripadvisor: Record<string, unknown>;
    plyx: Record<string, unknown>;
    booking: Record<string, unknown>;
    google_places: Record<string, unknown>;
    external: Record<string, boolean>;
  };
  imgbb: { key_configured: boolean };
  cards: Record<string, boolean>;
  reactions: Record<string, boolean>;
  general: { sync_interval: number; enabled_sources: string[] };
  instagram: Record<string, unknown>;
  google_reviews: { enabled: boolean; token_configured: boolean };
}

/** The answer of GET /admin/feed-settings for a resort with TripAdvisor set up and the rest left as it is. */
export function rawSettings(): RawSettings {
  return {
    sources: {
      tripadvisor: {
        enabled: true,
        key_configured: true,
        location_id: 1234567,
        language: 'en',
        base_url: 'https://api.example.test/api/v1',
        maldives_ranking: 12,
        maldives_total: 300,
      },
      plyx: { enabled: true, key_configured: false },
      booking: { enabled: false, key_configured: false, hotel_id: null },
      google_places: { enabled: true, key_configured: true, place_id: 'place-id-text' },
      external: { booking_enabled: false, agoda_enabled: true, holidaycheck_enabled: false },
    },
    imgbb: { key_configured: true },
    cards: { activity_in_feed: true, activity_in_quick_actions: false },
    reactions: {
      enabled: true,
      posts_enabled: true,
      reviews_enabled: true,
      trips_enabled: false,
      events_enabled: true,
      activities_enabled: true,
      instagram_enabled: true,
    },
    general: { sync_interval: 60, enabled_sources: ['tripadvisor', 'google_places', 'agoda'] },
    instagram: {
      configured: true,
      token_expires_at: '2099-01-19T05:00:00+05:00',
      token_updated_at: '2026-11-20T15:00:00+05:00',
      last_sync_at: '2026-11-22T08:30:00+05:00',
      last_sync_summary: 'Fetched 12 posts',
    },
    google_reviews: { enabled: false, token_configured: true },
  };
}

export interface FakeFeedSettings {
  /** What the portal holds now. */
  state: RawSettings;
  /** The keys and tokens the portal "stored", by name. Never answered. */
  secrets: Record<string, string>;
  /** The next import token the portal makes. */
  nextToken: string;
}

const REACTION_KEYS = ['enabled', 'posts_enabled', 'reviews_enabled', 'trips_enabled', 'events_enabled', 'activities_enabled', 'instagram_enabled'];

function missing(body: unknown, keys: readonly string[]): Record<string, string[]> {
  const sent = (body ?? {}) as Record<string, unknown>;
  const fields: Record<string, string[]> = {};
  for (const key of keys) if (typeof sent[key] !== 'boolean') fields[key] = [`The ${key} field is required.`];
  return fields;
}

function bodyOf(request: FakeRequest): Record<string, unknown> {
  return (request.body ?? {}) as Record<string, unknown>;
}

/** Adds the endpoints to `server` and answers the state they share. */
export function installFeedSettings(server: FakeServer, initial: RawSettings = rawSettings()): FakeFeedSettings {
  const fake: FakeFeedSettings = { state: initial, secrets: {}, nextToken: 'a'.repeat(32) + 'b'.repeat(32) };
  const idem = { idempotency: 'required' as const };

  server.get(BASE, () => ok(structuredClone(fake.state)));

  server.put(BASE, (request) => {
    const minutes = bodyOf(request).sync_interval;
    if (typeof minutes !== 'number' || minutes < 5) return validationFailed({ sync_interval: ['The sync interval must be at least 5.'] });
    fake.state.general.sync_interval = minutes;
    return ok(structuredClone(fake.state.general));
  }, idem);

  /** A keyed source: the key is kept only when one is sent. */
  const source = (path: string, block: () => Record<string, unknown>, stateKey: () => Record<string, unknown>, secretName: string) =>
    server.put(`${BASE}/${path}`, (request) => {
      const body = bodyOf(request);
      const target = stateKey();
      for (const [key, value] of Object.entries(body)) {
        if (key === 'api_key') {
          if (typeof value === 'string' && value.trim() !== '') {
            fake.secrets[secretName] = value.trim();
            target.key_configured = true;
          }
        } else if (key in target || key === 'enabled') {
          target[key] = value;
        }
      }
      return ok(structuredClone(block()));
    }, idem);

  source('tripadvisor', () => fake.state.sources.tripadvisor, () => fake.state.sources.tripadvisor, 'tripadvisor');
  source('plyx', () => fake.state.sources.plyx, () => fake.state.sources.plyx, 'plyx');
  source('booking', () => fake.state.sources.booking, () => fake.state.sources.booking, 'booking');
  source('google-places', () => fake.state.sources.google_places, () => fake.state.sources.google_places, 'google_places');

  server.put(`${BASE}/imgbb`, (request) => {
    const key = bodyOf(request).api_key;
    if (typeof key === 'string' && key.trim() !== '') {
      fake.secrets.imgbb = key.trim();
      fake.state.imgbb.key_configured = true;
    }
    return ok(structuredClone(fake.state.imgbb));
  }, idem);

  server.put(`${BASE}/external-reviews`, (request) => {
    const fields = missing(request.body, ['booking_enabled', 'agoda_enabled', 'holidaycheck_enabled']);
    if (Object.keys(fields).length > 0) return validationFailed(fields);
    Object.assign(fake.state.sources.external, bodyOf(request));
    return ok(structuredClone(fake.state.sources.external));
  }, idem);

  server.put(`${BASE}/cards`, (request) => {
    const fields = missing(request.body, ['activity_in_feed', 'activity_in_quick_actions']);
    if (Object.keys(fields).length > 0) return validationFailed(fields);
    Object.assign(fake.state.cards, bodyOf(request));
    return ok(structuredClone(fake.state.cards));
  }, idem);

  server.put(`${BASE}/reactions`, (request) => {
    const fields = missing(request.body, REACTION_KEYS);
    if (Object.keys(fields).length > 0) return validationFailed(fields);
    Object.assign(fake.state.reactions, bodyOf(request));
    return ok(structuredClone(fake.state.reactions));
  }, idem);

  server.put(`${BASE}/instagram`, (request) => {
    const token = String(bodyOf(request).access_token ?? '').trim();
    if (token === '') return validationFailed({ access_token: ['The access token field is required.'] });
    if (token.startsWith('bad')) return validationFailed({ access_token: ['Instagram rejected this token: the session has expired.'] });
    fake.secrets.instagram = token;
    fake.state.instagram = {
      ...fake.state.instagram,
      configured: true,
      token_expires_at: '2099-02-01T05:00:00+05:00',
      token_updated_at: '2026-11-23T09:00:00+05:00',
    };
    return ok(structuredClone(fake.state.instagram), { message: 'Verified the account of the resort.' });
  }, idem);

  server.get(`${BASE}/instagram/stats`, () => ok({ total_posts: 24, last_scraped: '2026-11-22T08:30:00+05:00' }));

  server.post(`${BASE}/tripadvisor/test`, () => ok({ ok: true, message: 'Connected successfully! Location: Example' }));
  server.post(`${BASE}/google-places/test`, () => ok({ ok: false, message: 'API Error: the key was refused.' }));
  server.post(`${BASE}/imgbb/test`, () => ok({ ok: true, message: 'The image host answered.' }));
  server.post(`${BASE}/instagram/test`, () => ok({ ok: true, message: 'The token works.' }));

  server.get(`${BASE}/google-reviews`, () => ok(structuredClone(fake.state.google_reviews)));
  server.put(`${BASE}/google-reviews`, (request) => {
    const enabled = bodyOf(request).enabled;
    if (typeof enabled !== 'boolean') return validationFailed({ enabled: ['The enabled field is required.'] });
    fake.state.google_reviews.enabled = enabled;
    return ok(structuredClone(fake.state.google_reviews));
  }, idem);
  server.post(`${BASE}/google-reviews/token`, () => {
    fake.secrets.import_token = fake.nextToken;
    fake.state.google_reviews.token_configured = true;
    return ok({ token: fake.nextToken });
  }, { idempotency: 'nostore' });

  return fake;
}

/** The capabilities of an Admin who may open the module. */
export const ADMIN_CAPS = ['feed_settings.access', 'settings.access', 'settings.menu'] as const;
