/**
 * Small pure helpers of the Surveys module: how an average is written, how long its bar is, and the words for counts.
 * Nothing here touches React, so all of it is unit-tested directly.
 */
import type { ResultSection, ScoreCounts, Suggestion } from './schemas';

/** The scale of every question: 1 to 5. */
export const SCORE_MAX = 5;

/** The mark that stands for "nobody answered yet" (never 0: an unanswered question has no score). */
export const NO_SCORE = '–';

/** An average written as a number with one decimal ("4.2"), or a dash when nobody answered. */
export function formatAverage(average: number | null | undefined): string {
  if (average === null || average === undefined || !Number.isFinite(average)) return NO_SCORE;
  return (Math.round(average * 10) / 10).toFixed(1);
}

/** How long the filled part of a bar is, from 0 to 1: the average out of 5. No average is an empty bar. */
export function scoreFraction(average: number | null | undefined): number {
  if (average === null || average === undefined || !Number.isFinite(average)) return 0;
  return Math.min(1, Math.max(0, average / SCORE_MAX));
}

/** The width of a bar's fill as a style value ("84%"), rounded to two decimals so the number is stable. */
export function percentWidth(fraction: number): `${number}%` {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  return `${Math.round(clamped * 10000) / 100}%`;
}

/** What a screen reader says for a bar: "Wellbeing, average 4.2 of 5", or "Wellbeing, no answers yet". */
export function scoreLabel(title: string, average: number | null | undefined): string {
  if (average === null || average === undefined || !Number.isFinite(average)) return `${title}, no answers yet`;
  return `${title}, average ${formatAverage(average)} of ${SCORE_MAX}`;
}

/** "1 answer", "14 answers". */
export function answersLabel(count: number): string {
  return count === 1 ? '1 answer' : `${count} answers`;
}

/** "1 link", "11 links". */
export function linksLabel(count: number): string {
  return count === 1 ? '1 link' : `${count} links`;
}

/** How many answers one score of a question has, as a share of everyone who answered it (0 when nobody did). */
export function scoreShare(counts: ScoreCounts, score: number): number {
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total === 0 || score < 1 || score > SCORE_MAX) return 0;
  return counts[score - 1] / total;
}

/** The average of one department link for a section, or null when the link has no answers to it. */
export function sectionAverageFor(section: ResultSection, linkId: number): number | null {
  const value = section.by_link[String(linkId)];
  return typeof value === 'number' ? value : null;
}

/** The name of a language from the round's own list, else the code in capitals, else a plain word. */
export function languageLabel(code: string, languages: Readonly<Record<string, string>>): string {
  const known = languages[code];
  if (known) return known;
  return code.trim() === '' ? 'Unknown language' : code.toUpperCase();
}

/** The suggestions of one question, in the order the server sent them. */
export interface SuggestionGroup {
  /** The question's key, which tells two questions apart. */
  key: string;
  /** The question in English. */
  question: string;
  rows: Suggestion[];
}

/**
 * Groups the rows by question. The groups come in the order their first row appears and the rows keep the server's order
 * (department, then text), so what is shown never depends on the order people answered in. A row with no text is left out.
 */
export function groupSuggestions(rows: readonly Suggestion[]): SuggestionGroup[] {
  const groups = new Map<string, SuggestionGroup>();
  for (const row of rows) {
    if (row.text.trim() === '') continue;
    let group = groups.get(row.question_key);
    if (!group) {
      group = { key: row.question_key, question: row.question || row.question_key, rows: [] };
      groups.set(row.question_key, group);
    }
    group.rows.push(row);
  }
  return Array.from(groups.values());
}
