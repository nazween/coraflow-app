/**
 * What a refused write shows. The server's 422 names the fields of the body (`month`, `period_label`, `entries`,
 * `entries.0.employee_id`, `entries.1.mention_count`); the form puts a message under the input or the row it is about, and
 * everything else becomes one sentence in a banner above Save.
 */
import { isApiError } from '@/lib/api';

import { errorSentence, type BannerTone, type ErrorLike } from '@/ui';

import { isBadAnswer, UNREAD_ANSWER_MESSAGE } from './schemas';

export interface Refusal {
  tone: BannerTone;
  /** The sentence of the banner above Save, or null when every message is under its own input. */
  message: string | null;
  /** The server's messages, by the server's own field names. Empty when the server named none. */
  fields: Record<string, string[]>;
}

/** The sentence for a person who may log, but did not log this batch (the server answers 403). */
export const NOT_YOUR_BATCH_MESSAGE = 'You can only change mentions you posted';

/** A message about one row of the list: `entries.2.mention_count`, `entries.0.employee_id`. */
const ROW_FIELD = /^entries\.\d+\.(employee_id|mention_count)$/;
/** The fields with one input of their own. */
const OWN_INPUT = new Set(['month', 'period_label']);

export interface DescribeRefusalOptions {
  /** Replaces the sentence of a 403: the edit and the delete have their own. */
  forbidden?: string;
}

/**
 * The one refusal of an error. An answer that never arrived (no connection, a timeout, a busy server) is a warning, and
 * its sentence says to try again; the save may or may not have reached the server. An answer the module could not read
 * is a warning too, for the same reason. Everything the server refused on purpose is a danger message.
 */
export function describeRefusal(error: unknown, options: DescribeRefusalOptions = {}): Refusal {
  if (isBadAnswer(error)) return { tone: 'warn', message: UNREAD_ANSWER_MESSAGE, fields: {} };
  if (!isApiError(error)) return { tone: 'danger', message: errorSentence(error as ErrorLike), fields: {} };

  if (error.status === 403) return { tone: 'danger', message: options.forbidden ?? errorSentence(error), fields: {} };
  if (error.isRetryable()) return { tone: 'warn', message: errorSentence(error), fields: {} };

  const fields = error.fields ?? {};
  const names = Object.keys(fields);
  // The list as a whole was refused: its sentence belongs to the banner, even when rows are named too.
  const wholeList = fields.entries?.join(' ');
  if (wholeList) return { tone: 'danger', message: wholeList, fields };

  const unplaced = names.filter((name) => !ROW_FIELD.test(name) && !OWN_INPUT.has(name));
  const messages = unplaced.flatMap((name) => fields[name] ?? []).join(' ');
  if (messages) return { tone: 'danger', message: messages, fields };
  if (names.length === 0) return { tone: 'danger', message: error.message.trim() || errorSentence(error), fields };
  return { tone: 'danger', message: null, fields };
}

/** The message the server put under the field `name`, if it did. */
export function fieldMessage(refusal: Refusal | null | undefined, name: string): string | undefined {
  return refusal?.fields[name]?.[0];
}
