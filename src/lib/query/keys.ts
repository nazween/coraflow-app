/** A query key: the module id first, then anything that tells two queries of the module apart. */
export type ModuleQueryKey = readonly [module: string, ...rest: unknown[]];

/**
 * Filters of a list, named as in the web form (plan 5.4). Any object will do, including one declared with an
 * `interface` (which has no index signature, so a `Record<string, unknown>` type would refuse it).
 */
export type ListFilters = object;

/** What a detail key holds: a database id as a number, anything else (a code, a UUID) as a string. */
export type DetailId = string | number;

export interface ModuleKeys {
  /** The module id every key starts with. */
  readonly module: string;
  /** Matches every query of the module: use it to invalidate a whole module. */
  all(): readonly [string];
  /** `[module, 'list']` for the unfiltered list, `[module, 'list', filters]` otherwise. */
  list(filters?: ListFilters): ModuleQueryKey;
  /**
   * `[module, 'detail', id]`. TanStack matches keys by value and type, and change notices carry numeric ids
   * (plan 7), so a canonical integer string ('123', never '007' or '1e3') becomes the number 123: a route param
   * and the notice's id then give the same key. Any other string stays as it is.
   */
  detail(id: DetailId): readonly [string, 'detail', DetailId];
  counts(): readonly [string, 'counts'];
  /** `[module, ...parts]` for anything else a module fetches. */
  custom(...parts: readonly unknown[]): ModuleQueryKey;
}

const cache = new Map<string, ModuleKeys>();

function hasFilters(filters: ListFilters | undefined | null): filters is ListFilters {
  return !!filters && Object.values(filters).some((value) => value !== undefined);
}

const CANONICAL_INTEGER = /^(0|-?[1-9]\d*)$/;

/** '123' -> 123, so a string route param and a numeric notice id give one key. Other values are left alone. */
export function canonicalId(id: DetailId): DetailId {
  if (typeof id !== 'string' || !CANONICAL_INTEGER.test(id)) return id;
  const value = Number(id);
  return Number.isSafeInteger(value) ? value : id;
}

/**
 * The query keys of one module (plan 9.4). Every key starts with the module id, so the default invalidation of a
 * change notice (`[id,'list']`, `[id,'detail',n.id]`, `[id,'counts']`) matches what the module fetched, and the
 * persistence filter can tell from key[0] which module a cached result belongs to.
 *
 * A module's own `keys.ts` calls it once: `export const exitPassKeys = keys('exit_pass')`.
 */
export function keys(module: string): ModuleKeys {
  if (typeof module !== 'string' || module.trim() === '') {
    throw new TypeError('keys(module) needs the module id as a non-empty string');
  }
  const existing = cache.get(module);
  if (existing) return existing;

  const all = Object.freeze([module] as const);
  const counts = Object.freeze([module, 'counts'] as const);
  const helpers: ModuleKeys = {
    module,
    all: () => all,
    list: (filters) => (hasFilters(filters) ? [module, 'list', filters] : [module, 'list']),
    detail: (id) => [module, 'detail', canonicalId(id)] as const,
    counts: () => counts,
    custom: (...parts) => [module, ...parts],
  };
  cache.set(module, helpers);
  return helpers;
}
