/**
 * The seam where part 2 (task B-APP-10: import and attendance) plugs into the screens of part 1.
 *
 *   setDetailActions(Component)   the block of actions on an activity's detail ("Attendance")
 *
 * The detail screen renders whatever is registered and nothing when nothing is. A slot component is a plain React component:
 * register it once at load (`setDetailActions(MyActions)`), and again with `null` to take it away. `useDetailActions()` reads
 * the current one and re-renders the screen when it changes.
 *
 * What a slot component must know:
 *  - There is one component for the slot. If the screen needs two buttons, the one component draws both, each behind its own
 *    check, and draws nothing at all when the person may use neither.
 *  - It is placed under the facts of the activity and above the management buttons, inside the scroll area, with no margin of
 *    its own: draw a `Card` or a `Group` with `space.gutter` at the sides.
 *  - It is mounted for every activity, so check `activity.track_attendance` and `activity.can.mark_attendance` before drawing
 *    anything. The activity is the one the screen last read (the row of a list while the detail loads), so `participants_count`
 *    may be missing.
 */
import { useSyncExternalStore, type ComponentType } from 'react';

import type { Activity } from './types';

export interface DetailActionsProps {
  /** The activity on screen, as the server last said it. */
  activity: Activity;
}

let detailActions: ComponentType<DetailActionsProps> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  for (const listener of [...listeners]) listener();
}

/** Registers the component that draws the detail's action block (or `null` to remove it). */
export function setDetailActions(component: ComponentType<DetailActionsProps> | null): void {
  if (detailActions === component) return;
  detailActions = component;
  changed();
}

/** The registered detail actions component, or null. */
export function useDetailActions(): ComponentType<DetailActionsProps> | null {
  return useSyncExternalStore(subscribe, () => detailActions, () => detailActions);
}

/** Takes the component away. For tests. */
export function resetSlots(): void {
  detailActions = null;
  changed();
}
