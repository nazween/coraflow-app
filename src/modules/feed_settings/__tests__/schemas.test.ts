import {
  MAX_SYNC_INTERVAL,
  MIN_SYNC_INTERVAL,
  REACTION_KEYS,
  cardsBody,
  clampSyncInterval,
  externalBody,
  feedSettingsSchema,
  instagramBody,
  instagramStatsSchema,
  reactionsBody,
  syncIntervalBody,
  testResultSchema,
  tokenAnswerSchema,
} from '../schemas';
import {
  SOURCE_CONFIGS,
  applySourceAnswer,
  buildSourceBody,
  defaultsFor,
  formSchemaFor,
  isSourceSlug,
  readSource,
  sourcePath,
} from '../sources';
import { expiryLine, expiryOf, expiryWords } from '../instagram';
import { rawSettings } from '../testing/fakeFeedSettings';

describe('feedSettingsSchema', () => {
  it('reads the whole GET answer', () => {
    const parsed = feedSettingsSchema.parse(rawSettings());
    expect(parsed.sources.tripadvisor.enabled).toBe(true);
    expect(parsed.sources.tripadvisor.location_id).toBe('1234567');
    expect(parsed.sources.booking.hotel_id).toBeNull();
    expect(parsed.reactions.trips_enabled).toBe(false);
    expect(parsed.general.sync_interval).toBe(60);
    expect(parsed.instagram.last_sync_summary).toBe('Fetched 12 posts');
    expect(parsed.google_reviews).toEqual({ enabled: false, token_configured: true });
  });

  it('keeps nulls as null and fills a missing optional field', () => {
    const raw = rawSettings();
    raw.instagram = { configured: false };
    (raw.sources.tripadvisor as Record<string, unknown>).maldives_ranking = null;
    delete (raw.sources.tripadvisor as Record<string, unknown>).language;
    const parsed = feedSettingsSchema.parse(raw);
    expect(parsed.instagram).toEqual({
      configured: false,
      token_expires_at: null,
      token_updated_at: null,
      last_sync_at: null,
      last_sync_summary: null,
    });
    expect(parsed.sources.tripadvisor.maldives_ranking).toBeNull();
    expect(parsed.sources.tripadvisor.language).toBeNull();
  });

  it('refuses an answer without a boolean the screens depend on', () => {
    const raw = rawSettings();
    delete raw.reactions.instagram_enabled;
    expect(feedSettingsSchema.safeParse(raw).success).toBe(false);
  });

  it('has no field that could hold a key or a token', () => {
    const serialised = JSON.stringify(feedSettingsSchema.parse({ ...rawSettings(), api_key: 'marker-key', access_token: 'marker-token' }));
    expect(serialised).not.toContain('marker-key');
    expect(serialised).not.toContain('marker-token');
  });

  it('reads the test result, the stats and the once-only token', () => {
    expect(testResultSchema.parse({ ok: true, message: 'Connected' })).toEqual({ ok: true, message: 'Connected' });
    expect(testResultSchema.parse({ ok: false })).toEqual({ ok: false, message: '' });
    expect(instagramStatsSchema.parse({ total_posts: 3, last_scraped: null })).toEqual({ total_posts: 3, last_scraped: null });
    expect(tokenAnswerSchema.safeParse({ token: 'abc' }).success).toBe(true);
    expect(tokenAnswerSchema.safeParse({ token: '' }).success).toBe(false);
    expect(tokenAnswerSchema.safeParse(null).success).toBe(false);
  });
});

describe('request bodies', () => {
  it('every reactions body carries all seven booleans, with the one change applied', () => {
    const current = feedSettingsSchema.parse(rawSettings()).reactions;
    const body = reactionsBody(current, { trips_enabled: true });
    expect(Object.keys(body).sort()).toEqual([...REACTION_KEYS].sort());
    expect(Object.values(body).every((value) => typeof value === 'boolean')).toBe(true);
    expect(body.trips_enabled).toBe(true);
    expect(body.posts_enabled).toBe(true);
  });

  it('the cards body carries both booleans and the external body all three', () => {
    const settings = feedSettingsSchema.parse(rawSettings());
    expect(cardsBody(settings.cards, { activity_in_quick_actions: true })).toEqual({
      activity_in_feed: true,
      activity_in_quick_actions: true,
    });
    expect(externalBody(settings.sources.external, { holidaycheck_enabled: true })).toEqual({
      booking_enabled: false,
      agoda_enabled: true,
      holidaycheck_enabled: true,
    });
  });

  it('keeps the sync interval between 5 minutes and a week', () => {
    expect(MIN_SYNC_INTERVAL).toBe(5);
    expect(clampSyncInterval(1)).toBe(5);
    expect(clampSyncInterval(0)).toBe(5);
    expect(clampSyncInterval(Number.NaN)).toBe(5);
    expect(clampSyncInterval(61.4)).toBe(61);
    expect(clampSyncInterval(99999)).toBe(MAX_SYNC_INTERVAL);
    expect(syncIntervalBody(30)).toEqual({ sync_interval: 30 });
  });

  it('trims the Instagram token', () => {
    expect(instagramBody('  abc  ')).toEqual({ access_token: 'abc' });
  });
});

describe('source configs', () => {
  const settings = feedSettingsSchema.parse(rawSettings());

  it('knows the five sources and nothing else', () => {
    expect(Object.keys(SOURCE_CONFIGS).sort()).toEqual(['booking', 'google-places', 'imgbb', 'plyx', 'tripadvisor']);
    expect(isSourceSlug('tripadvisor')).toBe(true);
    expect(isSourceSlug('cards')).toBe(false);
    expect(isSourceSlug('constructor')).toBe(false);
    expect(isSourceSlug(undefined)).toBe(false);
    expect(sourcePath('google-places')).toBe('/admin/feed-settings/google-places');
  });

  it('starts the form with the stored values and an empty key', () => {
    const config = SOURCE_CONFIGS.tripadvisor;
    const values = defaultsFor(config, readSource(settings, 'tripadvisor'));
    expect(values).toEqual({
      api_key: '',
      enabled: true,
      location_id: '1234567',
      language: 'en',
      maldives_ranking: '12',
      maldives_total: '300',
    });
  });

  it('sends no api_key when the key field is empty or only spaces', () => {
    const config = SOURCE_CONFIGS.tripadvisor;
    const values = defaultsFor(config, readSource(settings, 'tripadvisor'));
    expect('api_key' in buildSourceBody(config, values)).toBe(false);
    expect('api_key' in buildSourceBody(config, { ...values, api_key: '   ' })).toBe(false);
  });

  it('sends a typed key trimmed', () => {
    const config = SOURCE_CONFIGS.plyx;
    const body = buildSourceBody(config, { enabled: true, api_key: '  typed-key  ' });
    expect(body).toEqual({ enabled: true, api_key: 'typed-key' });
  });

  it('sends an emptied Maldives ranking as null, and leaves out other empty fields', () => {
    const config = SOURCE_CONFIGS.tripadvisor;
    const values = {
      ...defaultsFor(config, readSource(settings, 'tripadvisor')),
      maldives_ranking: '',
      maldives_total: '',
      location_id: '',
      language: '',
    };
    expect(buildSourceBody(config, values)).toEqual({ enabled: true, maldives_ranking: null, maldives_total: null });
  });

  it('sends whole numbers as numbers', () => {
    const config = SOURCE_CONFIGS.tripadvisor;
    const values = { ...defaultsFor(config, readSource(settings, 'tripadvisor')), location_id: ' 42 ', maldives_ranking: '7' };
    const body = buildSourceBody(config, values);
    expect(body.location_id).toBe(42);
    expect(body.maldives_ranking).toBe(7);
    expect(body.language).toBe('en');
  });

  it('imgbb has no Enabled switch: its body is the key alone, or nothing', () => {
    const config = SOURCE_CONFIGS.imgbb;
    expect(buildSourceBody(config, { api_key: 'typed' })).toEqual({ api_key: 'typed' });
    expect(buildSourceBody(config, { api_key: '' })).toEqual({});
  });

  it('refuses a location that is not a whole number, and text that is too long', () => {
    const schema = formSchemaFor(SOURCE_CONFIGS.tripadvisor);
    const base = { api_key: '', enabled: true, location_id: '12', language: 'en', maldives_ranking: '', maldives_total: '' };
    expect(schema.safeParse(base).success).toBe(true);
    expect(schema.safeParse({ ...base, location_id: '12.5' }).success).toBe(false);
    expect(schema.safeParse({ ...base, location_id: '0' }).success).toBe(false);
    expect(schema.safeParse({ ...base, maldives_total: 'abc' }).success).toBe(false);
    expect(schema.safeParse({ ...base, language: 'x'.repeat(11) }).success).toBe(false);
    expect(schema.safeParse({ ...base, api_key: 'k'.repeat(501) }).success).toBe(false);
  });

  it('puts the answer of a save into the settings, part by part', () => {
    const next = applySourceAnswer(settings, 'plyx', { enabled: false, key_configured: true });
    expect(next.sources.plyx).toEqual({ enabled: false, key_configured: true });
    expect(next.sources.tripadvisor).toBe(settings.sources.tripadvisor);
    expect(applySourceAnswer(settings, 'imgbb', { key_configured: false }).imgbb.key_configured).toBe(false);
    expect(applySourceAnswer(settings, 'google-places', { enabled: true, key_configured: true, place_id: 'x' }).sources.google_places.place_id).toBe('x');
  });
});

describe('Instagram expiry', () => {
  const now = Date.parse('2026-11-23T00:00:00+05:00');

  it('says how long the token has left', () => {
    expect(expiryOf(null, now)).toEqual({ state: 'unknown', days: null });
    expect(expiryOf('not a date', now).state).toBe('unknown');
    expect(expiryOf('2027-01-23T00:00:00+05:00', now).state).toBe('ok');
    expect(expiryOf('2026-12-01T00:00:00+05:00', now)).toEqual({ state: 'soon', days: 8 });
    expect(expiryOf('2026-11-20T00:00:00+05:00', now).state).toBe('expired');
  });

  it('writes the line and the words', () => {
    expect(expiryLine('2027-01-23T00:00:00+05:00', now)).toBe('Expires 23 Jan 2027');
    expect(expiryLine('2026-11-20T00:00:00+05:00', now)).toBe('Expired 20 Nov 2026');
    expect(expiryLine(null, now)).toBe('–');
    expect(expiryWords(expiryOf('2026-12-01T00:00:00+05:00', now))).toBe('8 days left');
    expect(expiryWords(expiryOf('2026-11-24T00:00:00+05:00', now))).toBe('1 day left');
    expect(expiryWords(expiryOf('2026-11-23T10:00:00+05:00', now))).toBe('Last day');
    expect(expiryWords(expiryOf('2026-11-20T00:00:00+05:00', now))).toBe('Expired');
    expect(expiryWords(expiryOf(null, now))).toBeNull();
  });
});
