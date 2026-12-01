import { create } from 'zustand';

import { cleanIds } from './schemas';

/**
 * The people picked in select mode on the Permissions list. It lives in memory only (ids, no names), and it is a store of its
 * own because two screens read it: the list, where the picking happens, and Templates, which is pushed on top of the list and
 * applies a template to the same people. The list clears it when it closes, and a write that went through clears it too.
 */
interface SelectionState {
  /** Select mode: rows show a checkbox and the glass bar offers the two bulk actions. */
  selecting: boolean;
  /** The picked ids, by id for a quick answer to "is this row picked?". */
  picked: Record<number, true>;
  /** Starts select mode, optionally with the person who was long-pressed already picked. */
  start: (id?: number) => void;
  toggle: (id: number) => void;
  /** Picks every id given (the rows loaded so far), keeping the ones already picked. */
  pickAll: (ids: readonly number[]) => void;
  /** Un-picks everyone but stays in select mode. */
  clear: () => void;
  /** Leaves select mode and forgets the picks. */
  stop: () => void;
}

export const usePermissionSelection = create<SelectionState>((set) => ({
  selecting: false,
  picked: {},
  start: (id) => set({ selecting: true, picked: id === undefined ? {} : { [id]: true } }),
  toggle: (id) =>
    set((state) => {
      const picked = { ...state.picked };
      if (picked[id]) delete picked[id];
      else picked[id] = true;
      return { picked };
    }),
  pickAll: (ids) =>
    set((state) => {
      const picked = { ...state.picked };
      for (const id of ids) picked[id] = true;
      return { picked };
    }),
  clear: () => set({ picked: {} }),
  stop: () => set({ selecting: false, picked: {} }),
}));

/** The picked ids, ascending, without duplicates. */
export function pickedIds(picked: Record<number, true>): number[] {
  return cleanIds(Object.keys(picked).map(Number));
}

/** Back to nothing picked. Tests call it between cases; the list does it when it closes. */
export function resetPermissionSelection(): void {
  usePermissionSelection.getState().stop();
}
