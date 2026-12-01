import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * What the signed-in person may do: the `capabilities` list of `GET /me` (master plan section 6), wrapped so that
 * code can ask `can('exit_pass.approve')` without knowing how the list is stored.
 *
 * The server decides; the app only reads. A key that is missing from the list is a "no", and so is the whole list
 * while it is not known yet (before sign-in, or while `me` has not loaded).
 */
export interface Caps {
  /** The granted keys, sorted, without duplicates. */
  readonly list: readonly string[];
  /** True when the key is granted. A missing or empty key is never granted. */
  can(cap: string | null | undefined): boolean;
  /** True when at least one of the keys is granted. An empty list is false. */
  canAny(caps: readonly (string | null | undefined)[]): boolean;
}

/** Anything the registry functions accept where they need the person's capabilities. */
export type CapsInput = Caps | ReadonlySet<string> | readonly string[] | null | undefined;

function isKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Builds the helper for a list of keys. The list is copied, so a later change to the array does not change it.
 * Entries that are not non-empty strings are ignored.
 */
export function createCaps(list?: Iterable<string> | null): Caps {
  const granted = new Set<string>();
  if (list) {
    for (const item of list) {
      if (isKey(item)) granted.add(item);
    }
  }
  const sorted = Object.freeze([...granted].sort());
  // Closures, not methods that read `this`, so `const { can } = caps` keeps working.
  const can = (cap: string | null | undefined): boolean => isKey(cap) && granted.has(cap);
  const canAny = (caps: readonly (string | null | undefined)[]): boolean => caps.some(can);
  return Object.freeze({ list: sorted, can, canAny });
}

/** Grants nothing. What `useCan` sees when no provider is mounted, and what a null list becomes. */
export const NO_CAPS: Caps = createCaps([]);

/** Turns whatever a caller holds (a `Caps`, a `Set`, a plain list, or nothing) into a `Caps`. */
export function toCaps(input: CapsInput): Caps {
  if (!input) return NO_CAPS;
  if (!Array.isArray(input) && !(input instanceof Set)) return input as Caps;
  return createCaps(input as Iterable<string>);
}

export const CapsContext = createContext<Caps>(NO_CAPS);

export interface CapsProviderProps {
  /** `me.capabilities`. `null` or `undefined` (not known yet) grants nothing. */
  capabilities: readonly string[] | null | undefined;
  children?: ReactNode;
}

/**
 * Provides the person's capabilities to the tree below it. The shell mounts it once, above the navigator, from
 * `me.capabilities`. The `Caps` object only changes when the set of keys changes, so passing a new array with the
 * same keys on every render does not re-render the screens that read it.
 */
export function CapsProvider({ capabilities, children }: CapsProviderProps) {
  // The content of the list, in a form React can compare by value.
  const signature = capabilities ? createCaps(capabilities).list.join('\n') : '';
  const caps = useMemo(() => createCaps(signature === '' ? [] : signature.split('\n')), [signature]);
  return <CapsContext.Provider value={caps}>{children}</CapsContext.Provider>;
}

/** The person's capabilities. Prefer `useCan` when one key is enough. */
export function useCaps(): Caps {
  return useContext(CapsContext);
}

/** True when the signed-in person holds the key. Re-renders the caller when the capabilities change. */
export function useCan(cap: string | null | undefined): boolean {
  return useContext(CapsContext).can(cap);
}

/** True when the signed-in person holds at least one of the keys. */
export function useCanAny(caps: readonly (string | null | undefined)[]): boolean {
  return useContext(CapsContext).canAny(caps);
}
