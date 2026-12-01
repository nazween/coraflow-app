import type { ChangeNotice, PulseAnswer } from './types';

/** How many accepted notices the tracker remembers for its duplicate check. */
export const SEEN_MEMORY = 200;
/** Refetch spread (seconds) for a pulse change in a module whose value came from a shared scope. */
export const PULSE_SPREAD_WIDE = 30;
/** Refetch spread (seconds) for a pulse change in any other module, and the default for a notice. */
export const PULSE_SPREAD_DEFAULT = 3;
const MIN_SPREAD = 1;
const MAX_SPREAD = 60;

/** A spread from the server: a number of seconds, clamped to 1-60, 3 when missing or not a number. */
export function normaliseSpread(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) return PULSE_SPREAD_DEFAULT;
  return Math.min(MAX_SPREAD, Math.max(MIN_SPREAD, n));
}

/** A version from the server: a finite number, or digits in a string (a database may send a big integer as text). */
export function toVersion(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && /^\d{1,15}$/.test(value)) return Number(value);
  return null;
}

/** An id as a comparable value: 7 and "7" name the same record. */
export function idKey(id: number | string | null | undefined): string | null {
  return id === null || id === undefined ? null : String(id);
}

function noticeKey(n: ChangeNotice): string {
  return JSON.stringify([n.module, n.entity, idKey(n.id), n.action, n.version]);
}

export interface VersionTracker {
  /** The highest version seen per module (from socket notices and the pulse). */
  readonly lastVersion: ReadonlyMap<string, number>;
  /**
   * True when the notice is new. It is dropped only when the very same notice (module, entity, id, action,
   * version) was accepted before: two different notices with one version both pass, and so does a notice below
   * the highest version, because a version only orders events and does not identify them.
   */
  accept(notice: ChangeNotice): boolean;
  /**
   * Turns a pulse answer into synthetic notices: one for each module whose version is above the last one seen
   * (a module never seen counts as 0). Equal or lower values produce nothing.
   */
  applyPulse(answer: Pick<PulseAnswer, 'versions' | 'wide'>): ChangeNotice[];
  reset(): void;
}

export function createVersionTracker(): VersionTracker {
  const lastVersion = new Map<string, number>();
  const seen = new Set<string>();

  return {
    lastVersion,

    accept(notice) {
      if (typeof notice.version !== 'number' || !Number.isFinite(notice.version)) return false;
      const key = noticeKey(notice);
      if (seen.has(key)) return false;
      seen.add(key);
      if (seen.size > SEEN_MEMORY) {
        // A Set iterates in insertion order, so the first value is the oldest.
        const oldest = seen.values().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      if (notice.version > (lastVersion.get(notice.module) ?? 0)) lastVersion.set(notice.module, notice.version);
      return true;
    },

    applyPulse(answer) {
      const versions = answer?.versions;
      if (!versions || typeof versions !== 'object' || Array.isArray(versions)) return [];
      const wide = new Set(Array.isArray(answer.wide) ? answer.wide : []);
      const out: ChangeNotice[] = [];
      for (const [module, raw] of Object.entries(versions)) {
        const version = toVersion(raw);
        if (version === null || version <= (lastVersion.get(module) ?? 0)) continue;
        lastVersion.set(module, version);
        out.push({
          module,
          entity: '*',
          id: null,
          action: 'changed',
          version,
          spread: wide.has(module) ? PULSE_SPREAD_WIDE : PULSE_SPREAD_DEFAULT,
        });
      }
      return out;
    },

    reset() {
      lastVersion.clear();
      seen.clear();
    },
  };
}
