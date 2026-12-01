/**
 * Putting a short list in order with up and down buttons: the four tie-breakers (NL-09) and the teams of a tie (NL-10).
 * Pure functions: `order.test.ts`.
 */
import type { LeagueTie, StandingRow } from '../schemas';

/** A copy of `list` with the item at `index` moved one place (`-1` up, `1` down). A move off either end changes nothing. */
export function moveItem<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  const next = [...list];
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** True when the two lists hold the same items in the same order. */
export function sameOrder<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/** One tie as a key that does not depend on the order of its teams: "1-2-5". */
export function tieKey(tie: Pick<LeagueTie, 'team_ids'>): string {
  return [...tie.team_ids].sort((a, b) => a - b).join('-');
}

/** The teams of a tie in the order the table shows them now (the first line of the editor's list). */
export function currentTieOrder(ids: readonly number[], standings: readonly Pick<StandingRow, 'team_id'>[]): number[] {
  const rank = new Map(standings.map((row, index) => [row.team_id, index] as const));
  return [...ids].sort((a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER));
}
