/**
 * The payloads of the Staff Survey endpoints, HR side (wave D plan section 5.4, API reference `api-v1/survey.md`), and
 * the rules of the three small forms.
 *
 * The results and the suggestions come straight out of a server service (`SurveyResults`), so those mappers are
 * tolerant: a missing or odd number becomes 0 or "no average" instead of a thrown error that would blank the screen,
 * PHP's empty array `[]` is accepted where an object is expected, and a number sent as text ("12") is a number. The
 * schemas also drop every key they do not name, so nothing a later server version adds can reach a screen by accident.
 */
import { z } from 'zod';

/** The longest round title and department name the server takes (SURV-02 and SURV-05). */
export const ROUND_TITLE_MAX = 160;
export const LINK_NAME_MAX = 120;

/** A whole number from the server; junk or nothing counts as 0. */
const count = z.coerce.number().int().min(0).catch(0);

/** A positive row id. A number sent as text is accepted. */
const rowId = z.coerce.number().int().positive();

/** A switch the server may send as true/false, 1/0 or "1"/"0". */
const flag = z
  .union([z.boolean(), z.number(), z.string()])
  .transform((value) => value === true || value === 1 || value === '1' || value === 'true');

/** A score: a number, or null when nobody answered (the server never sends 0 for that). */
const average = z
  .preprocess(
    (value) => (value === null || value === undefined || value === '' ? null : Number(value)),
    z.number().finite().nullable(),
  )
  .catch(null);

/** A text that may be missing. */
const text = z.string().catch('');

// ---------------------------------------------------------------------------------------------------------------------
// Rounds and links
// ---------------------------------------------------------------------------------------------------------------------

/** `open` takes answers; anything else counts as closed, so a word this app does not know never claims "Accepting answers". */
const roundStatus = z.string().transform((status): RoundStatus => (status === 'open' ? 'open' : 'closed'));
export type RoundStatus = 'open' | 'closed';

/** The round as the list and every round write send it. `created_at` is ISO 8601 with the offset, or null. */
export const roundSchema = z.object({
  id: rowId,
  title: text,
  status: roundStatus,
  responses_count: count,
  links_count: count,
  created_at: z.string().nullable().catch(null),
});
export type Round = z.infer<typeof roundSchema>;

export const roundListSchema = z.array(roundSchema);

/** The head of `GET /surveys/{id}`: the round without its counts. */
export const roundHeadSchema = z.object({ id: rowId, title: text, status: roundStatus });
export type RoundHead = z.infer<typeof roundHeadSchema>;

/**
 * One department's address. `url` is the public page people answer on; the link's secret token is only inside it. The
 * app draws the QR code from `url` and opens it in the phone's browser, and never calls it itself.
 */
export const linkSchema = z.object({
  id: rowId,
  name: text,
  url: z.string(),
  is_open: flag,
  responses: count,
});
export type SurveyLink = z.infer<typeof linkSchema>;

/** One choice of a profile filter: `key` is what the `gender`, `level` and `tenure` filters take. */
const profileOptionSchema = z.object({ key: z.coerce.string(), label: text });
const profileSchema = z.object({
  key: z.coerce.string(),
  label: text,
  options: z.array(profileOptionSchema).catch([]),
});
export type ProfileFilter = z.infer<typeof profileSchema>;

/** `{en: 'English', ...}`. PHP sends an empty array `[]` for an empty map. */
const languagesSchema = z
  .preprocess((value) => (Array.isArray(value) ? {} : value), z.record(z.string(), z.string()))
  .catch({});

/** `GET /surveys/{id}`: the round, its links, the profile filter choices and the languages. */
export const roundDetailSchema = z.object({
  survey: roundHeadSchema,
  links: z.array(linkSchema),
  profile: z.array(profileSchema).catch([]),
  languages: languagesSchema,
});
export type RoundDetail = z.infer<typeof roundDetailSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------------------------------

/** The five scores of a question, index 0 for a score of 1 up to index 4 for a score of 5. */
export type ScoreCounts = [number, number, number, number, number];

function toCounts(value: unknown): ScoreCounts {
  const out: ScoreCounts = [0, 0, 0, 0, 0];
  if (typeof value !== 'object' || value === null) return out;
  const source = value as Record<string, unknown>;
  for (let score = 1; score <= 5; score += 1) {
    // `{"1": 0, ..., "5": 2}` is what the server sends. A plain list is read from score 1 at index 0.
    const raw = Array.isArray(value) ? value[score - 1] : source[String(score)];
    const n = Number(raw);
    out[score - 1] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return out;
}

const countsSchema = z.unknown().transform(toCounts);

/** A map from a link id to its score; PHP sends `[]` when there are no links. */
const byLinkSchema = z
  .preprocess((value) => (Array.isArray(value) ? {} : value), z.record(z.string(), average))
  .catch({});

export const sectionSchema = z.object({
  key: z.coerce.string(),
  title: text,
  /** The average of the whole section, or null when nobody answered it. */
  overall: average,
  /** The average per department link, by the link's id (as text). */
  by_link: byLinkSchema,
});
export type ResultSection = z.infer<typeof sectionSchema>;

export const questionSchema = z
  .object({
    key: z.coerce.string(),
    section: z.coerce.string(),
    text,
    avg: average,
    counts: countsSchema,
    answered: z.coerce.number().int().min(0).optional().catch(undefined),
  })
  .transform((question) => ({
    ...question,
    // A server that leaves `answered` out is read from the five counts.
    answered: question.answered ?? question.counts.reduce((sum, n) => sum + n, 0),
  }));
export type ResultQuestion = z.infer<typeof questionSchema>;

const linkCountSchema = z.object({ id: rowId, name: text, count });

/** `GET /surveys/{id}/results`: what `SurveyResults::summary()` returns. */
export const resultsSchema = z.object({
  total: count,
  links: z.array(linkCountSchema).catch([]),
  sections: z.array(sectionSchema).catch([]),
  questions: z.array(questionSchema).catch([]),
});
export type SurveyResults = z.infer<typeof resultsSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------------------------------------------------

export const suggestionSchema = z.object({
  department: text,
  /** `en`, `bn` or `dv`: the language the person answered in. */
  language: text,
  question_key: z.coerce.string(),
  question: text,
  /** What the person wrote, as written. */
  text: z.string(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

/**
 * `GET /surveys/{id}/suggestions`. Each row is checked on its own and a bad one is dropped, so one odd row cannot empty the
 * whole list (which would read as "No suggestions yet").
 */
export const suggestionsSchema = z.object({
  rows: z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((row): Suggestion[] => {
        const parsed = suggestionSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
});

// ---------------------------------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The five filters of the results and the suggestions (`SurveyResults::FILTERS`), in the order the screens show them.
 * `link` is a department link's id; the other four are the keys of the profile choices and the language code.
 */
export const FILTER_KEYS = ['link', 'gender', 'level', 'tenure', 'language'] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type ResultFilters = Partial<Record<FilterKey, string>>;

/** Only the five known filters, only the ones that hold text, always in the same order (so one filter set is one cache key). */
export function cleanFilters(filters: Partial<Record<string, string | null | undefined>> | null | undefined): ResultFilters {
  const clean: ResultFilters = {};
  if (!filters) return clean;
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (typeof value === 'string' && value.trim() !== '') clean[key] = value;
  }
  return clean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------------------------------

export const MESSAGE_TITLE_REQUIRED = 'Enter a title.';
export const MESSAGE_TITLE_TOO_LONG = `A title can have at most ${ROUND_TITLE_MAX} characters.`;
export const MESSAGE_NAME_REQUIRED = 'Enter a department name.';
export const MESSAGE_NAME_TOO_LONG = `A name can have at most ${LINK_NAME_MAX} characters.`;

/** The text of the title field, trimmed as the server trims it. */
export const roundTitleSchema = z.string().trim().min(1, MESSAGE_TITLE_REQUIRED).max(ROUND_TITLE_MAX, MESSAGE_TITLE_TOO_LONG);

/** The text of the department name field. */
export const linkNameSchema = z.string().trim().min(1, MESSAGE_NAME_REQUIRED).max(LINK_NAME_MAX, MESSAGE_NAME_TOO_LONG);
