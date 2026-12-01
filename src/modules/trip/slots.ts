/**
 * The two seams where part 2 (task B-APP-06: manage, history, the trip desk and the roll call) plugs into the screens of part 1.
 *
 *   setHubHeaderAction(Component)  the button or buttons in the header of the upcoming trips screen ("Manage", "Trip desk")
 *   setDetailActions(Component)    the block of actions on a trip's detail ("Edit", "Participants", "Roll call")
 *
 * Both screens render whatever is registered and nothing when nothing is. A slot component is a plain React component:
 * register it once at load (`setHubHeaderAction(MyButtons)`), and again with `null` to take it away. `useHubHeaderAction()` and
 * `useDetailActions()` read the current one and re-render the screen when it changes.
 *
 * What a slot component must know:
 *  - There is one component per slot. If a screen needs two buttons ("Manage" for `trip.manage_list`, "Trip desk" for
 *    `trip.security`), the one component draws both, each behind its own capability check (`useCan`), and draws nothing at all
 *    when the person may use neither.
 *  - The hub slot sits in the trailing end of the screen's navigation bar: keep it to buttons that are 44 pt high (`GlassButton`
 *    with a label, or two of them in a row) and give each an `accessibilityLabel`.
 *  - The detail slot is placed under the Join card, inside the scroll area, with no margin of its own: draw a `Card` or a `Group`
 *    with `space.gutter` at the sides. It is mounted for every trip, so check `trip.can.manage` and `trip.can.roll_call` (or the
 *    capability) before drawing anything, and return null when there is nothing to show.
 *  - The detail slot gets the trip as the screen last read it. `trip.staff` and `trip.third_party` are empty while the detail is
 *    still loading (the row of the list stands in for it): check `placeholder` before relying on them.
 */
import { useSyncExternalStore, type ComponentType } from 'react';

import type { TripDetail } from './types';

export interface DetailActionsProps {
  /** The trip on screen, as the server last said it (or the list's row while the detail loads: see `placeholder`). */
  trip: TripDetail;
  /** True while `trip` is only the row of a list, with no people. */
  placeholder: boolean;
}

let hubHeaderAction: ComponentType | null = null;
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

/** Registers the component that draws the hub's header buttons (or `null` to remove it). */
export function setHubHeaderAction(component: ComponentType | null): void {
  if (hubHeaderAction === component) return;
  hubHeaderAction = component;
  changed();
}

/** Registers the component that draws the detail's action block (or `null` to remove it). */
export function setDetailActions(component: ComponentType<DetailActionsProps> | null): void {
  if (detailActions === component) return;
  detailActions = component;
  changed();
}

/** The registered header component, or null. */
export function useHubHeaderAction(): ComponentType | null {
  return useSyncExternalStore(subscribe, () => hubHeaderAction, () => hubHeaderAction);
}

/** The registered detail actions component, or null. */
export function useDetailActions(): ComponentType<DetailActionsProps> | null {
  return useSyncExternalStore(subscribe, () => detailActions, () => detailActions);
}

/** Takes both components away. For tests. */
export function resetSlots(): void {
  hubHeaderAction = null;
  detailActions = null;
  changed();
}
