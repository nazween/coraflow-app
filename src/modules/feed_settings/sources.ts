/**
 * What differs between the sources that share one screen (SourceScreen): their name, their fields, whether they have an
 * Enabled switch, and where their block lives in the settings answer. One config per source drives the form, the
 * zod rules, the request body and the cache update, so a seventh source is one more entry.
 *
 * Rules of the body (decision D12, backend handoff D-BE-07):
 *  - An empty key is never sent: the server keeps the stored one. A typed key is sent trimmed.
 *  - A text field that is empty is left out (the server keeps what it has).
 *  - An integer field that is empty is left out, except a `clearable` one (the Maldives ranking and total), which is
 *    sent as null: the server clears a value only when it is sent as an explicit null.
 */
import { z } from 'zod';

import type { IconName } from '@/ui';

import {
  bookingBlockSchema,
  googlePlacesBlockSchema,
  imgbbBlockSchema,
  plyxBlockSchema,
  tripadvisorBlockSchema,
  type ExternalBlock,
  type FeedSettings,
} from './schemas';

export type SourceSlug = 'tripadvisor' | 'plyx' | 'booking' | 'google-places' | 'imgbb';

/** The "Test connection" routes (POST .../<service>/test). */
export type TestService = 'tripadvisor' | 'google-places' | 'imgbb' | 'instagram';

export interface FieldSpec {
  /** The name in the request body and in the 422 `fields`. */
  name: string;
  label: string;
  hint?: string;
  kind: 'text' | 'integer';
  maxLength?: number;
  /** An empty integer is sent as null, which clears the stored value. */
  clearable?: boolean;
  /** Placeholder for a field with no value. */
  placeholder?: string;
}

export interface SourceConfig {
  slug: SourceSlug;
  title: string;
  icon: IconName;
  /** The sentence under the title of the list row. */
  rowSubtitle: string;
  /** What the source is, at the top of its screen. */
  blurb: string;
  /** The Enabled switch's words. A source without one (the image host) is always on. */
  enabled?: { title: string; subtitle: string };
  secret: { label: string; emptyPlaceholder: string };
  fields: readonly FieldSpec[];
  test?: { service: TestService; label: string };
  /** The scraped-reviews switch this source also owns (Booking.com has both an API source and a scraped one). */
  scraped?: { key: keyof ExternalBlock; title: string; subtitle: string };
}

export const SOURCE_CONFIGS: Record<SourceSlug, SourceConfig> = {
  tripadvisor: {
    slug: 'tripadvisor',
    title: 'TripAdvisor',
    icon: 'starbubble',
    rowSubtitle: 'Reviews and the Maldives ranking',
    blurb: 'Guest reviews and the resort ranking shown in the feed.',
    enabled: { title: 'Show TripAdvisor in the feed', subtitle: 'Needs a key and a location ID.' },
    secret: { label: 'API key', emptyPlaceholder: 'Paste the TripAdvisor key' },
    fields: [
      { name: 'location_id', label: 'Location ID', kind: 'integer', hint: 'The number in the TripAdvisor page address.' },
      { name: 'language', label: 'Language', kind: 'text', maxLength: 10, hint: 'A short code, for example en.' },
      {
        name: 'maldives_ranking',
        label: 'Maldives ranking',
        kind: 'integer',
        clearable: true,
        hint: 'Empty it and save to clear the ranking.',
      },
      { name: 'maldives_total', label: 'Ranked out of', kind: 'integer', clearable: true },
    ],
    test: { service: 'tripadvisor', label: 'Test connection' },
  },
  plyx: {
    slug: 'plyx',
    title: 'Plyx',
    icon: 'chart',
    rowSubtitle: 'Reviews from Plyx',
    blurb: 'Reviews fetched from Plyx on every sync.',
    enabled: { title: 'Show Plyx in the feed', subtitle: 'Needs a key.' },
    secret: { label: 'API key', emptyPlaceholder: 'Paste the Plyx key' },
    fields: [],
  },
  booking: {
    slug: 'booking',
    title: 'Booking.com',
    icon: 'building',
    rowSubtitle: 'API key and hotel ID',
    blurb: 'Booking.com reviews through its partner API. Save the details now; Booking.com is still opening this up.',
    enabled: { title: 'Use the Booking.com API', subtitle: 'Needs a key and a hotel ID.' },
    secret: { label: 'API key', emptyPlaceholder: 'Paste the Booking.com key' },
    fields: [{ name: 'hotel_id', label: 'Hotel ID', kind: 'text', maxLength: 100, hint: 'Your Booking.com property ID.' }],
    scraped: {
      key: 'booking_enabled',
      title: 'Show scraped Booking.com reviews',
      subtitle: 'Reviews collected by the review monitor.',
    },
  },
  'google-places': {
    slug: 'google-places',
    title: 'Google Places',
    icon: 'pin',
    rowSubtitle: 'Google reviews by place ID',
    blurb: 'Google reviews for the resort.',
    enabled: { title: 'Show Google reviews in the feed', subtitle: 'Needs a key and a place ID.' },
    secret: { label: 'API key', emptyPlaceholder: 'Paste the Google key' },
    fields: [{ name: 'place_id', label: 'Place ID', kind: 'text', maxLength: 200 }],
    test: { service: 'google-places', label: 'Test connection' },
  },
  imgbb: {
    slug: 'imgbb',
    title: 'imgbb',
    icon: 'cloud-check',
    rowSubtitle: 'Where feed photos are stored',
    blurb: 'The image host that keeps photos from feed posts.',
    secret: { label: 'API key', emptyPlaceholder: 'Paste the imgbb key' },
    fields: [],
    test: { service: 'imgbb', label: 'Test connection' },
  },
};

export function isSourceSlug(value: string | undefined): value is SourceSlug {
  return value !== undefined && Object.prototype.hasOwnProperty.call(SOURCE_CONFIGS, value);
}

/** The form's values: the Enabled switch, the key being typed, and the plain fields as text. */
export type SourceFormValues = Record<string, string | boolean>;

/** What the stored block says, for the screen and for the form's starting values. */
export interface SourceState {
  enabled: boolean | null;
  keyConfigured: boolean;
  values: Record<string, string>;
}

export function readSource(settings: FeedSettings, slug: SourceSlug): SourceState {
  switch (slug) {
    case 'tripadvisor': {
      const block = settings.sources.tripadvisor;
      return {
        enabled: block.enabled,
        keyConfigured: block.key_configured,
        values: {
          location_id: block.location_id ?? '',
          language: block.language ?? '',
          maldives_ranking: block.maldives_ranking === null ? '' : String(block.maldives_ranking),
          maldives_total: block.maldives_total === null ? '' : String(block.maldives_total),
        },
      };
    }
    case 'plyx':
      return { enabled: settings.sources.plyx.enabled, keyConfigured: settings.sources.plyx.key_configured, values: {} };
    case 'booking':
      return {
        enabled: settings.sources.booking.enabled,
        keyConfigured: settings.sources.booking.key_configured,
        values: { hotel_id: settings.sources.booking.hotel_id ?? '' },
      };
    case 'google-places':
      return {
        enabled: settings.sources.google_places.enabled,
        keyConfigured: settings.sources.google_places.key_configured,
        values: { place_id: settings.sources.google_places.place_id ?? '' },
      };
    case 'imgbb':
      return { enabled: null, keyConfigured: settings.imgbb.key_configured, values: {} };
  }
}

/** The starting values of the form: the key field is always empty, a stored key is never shown. */
export function defaultsFor(config: SourceConfig, state: SourceState): SourceFormValues {
  const values: SourceFormValues = { api_key: '' };
  if (config.enabled) values.enabled = state.enabled ?? false;
  for (const field of config.fields) values[field.name] = state.values[field.name] ?? '';
  return values;
}

const WHOLE_NUMBER = /^\d{1,9}$/;

/** The client-side rules: a quick check before the request. The server stays the authority and its 422 is shown as it comes. */
export function formSchemaFor(config: SourceConfig) {
  const shape: Record<string, z.ZodType> = {
    api_key: z.string().max(500, 'The key is too long.'),
  };
  if (config.enabled) shape.enabled = z.boolean();
  for (const field of config.fields) {
    if (field.kind === 'integer') {
      shape[field.name] = z
        .string()
        .trim()
        .refine((value) => value === '' || (WHOLE_NUMBER.test(value) && Number(value) >= 1), 'Enter a whole number, 1 or more.');
    } else {
      const max = field.maxLength ?? 255;
      shape[field.name] = z.string().trim().max(max, `Use ${max} characters or fewer.`);
    }
  }
  return z.object(shape);
}

/**
 * The PUT body of a source. The key is in it only when something was typed.
 * (The imgbb body is `{api_key}` and the other bodies are their own fields: the server ignores what is not its own.)
 */
export function buildSourceBody(config: SourceConfig, values: SourceFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (config.enabled) body.enabled = values.enabled === true;

  const key = typeof values.api_key === 'string' ? values.api_key.trim() : '';
  if (key !== '') body.api_key = key;

  for (const field of config.fields) {
    const raw = typeof values[field.name] === 'string' ? (values[field.name] as string).trim() : '';
    if (field.kind === 'integer') {
      if (raw !== '') body[field.name] = Number(raw);
      else if (field.clearable) body[field.name] = null;
    } else if (raw !== '') {
      body[field.name] = raw;
    }
  }
  return body;
}

/** Reads the PUT answer (the fresh block of this source) and puts it into the settings the screen holds. */
export function applySourceAnswer(settings: FeedSettings, slug: SourceSlug, answer: unknown): FeedSettings {
  switch (slug) {
    case 'tripadvisor':
      return { ...settings, sources: { ...settings.sources, tripadvisor: tripadvisorBlockSchema.parse(answer) } };
    case 'plyx':
      return { ...settings, sources: { ...settings.sources, plyx: plyxBlockSchema.parse(answer) } };
    case 'booking':
      return { ...settings, sources: { ...settings.sources, booking: bookingBlockSchema.parse(answer) } };
    case 'google-places':
      return { ...settings, sources: { ...settings.sources, google_places: googlePlacesBlockSchema.parse(answer) } };
    case 'imgbb':
      return { ...settings, imgbb: imgbbBlockSchema.parse(answer) };
  }
}

/** The path of a source's PUT (below /admin/feed-settings). */
export function sourcePath(slug: SourceSlug): string {
  return `/admin/feed-settings/${slug}`;
}
