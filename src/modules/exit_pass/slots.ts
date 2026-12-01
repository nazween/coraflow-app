/**
 * The two seams where part 2 (task B-APP-03: approvals and the gate) plugs into the screens of part 1.
 *
 *   setHubRows(Component)      the entry rows of the hub ("Approvals" with its count, "Gate")
 *   setDetailFooter(Component) the floating footer of a pass's detail (Approve and Reject, Let through and Stop)
 *
 * Both screens render whatever is registered and work with nothing registered. A slot component is a plain React component:
 * register it once at load (`setHubRows(MyRows)`), and again with `null` to take it away. `useHubRows()` and `useDetailFooter()`
 * read the current one and re-render the screen when it changes.
 *
 * What a slot component must know:
 *  - The hub draws the "All passes" row and the "Request for other people" row itself. The slot adds Approvals and Gate.
 *  - The hub mounts the hub slot only for a person who holds `exit_pass.approve` or `exit_pass.security`, and tells it which
 *    (`canApprove`, `canGate`), so the slot does not have to ask again. It should draw nothing for a flag that is false.
 *  - The hub slot draws one `Card` of `Row`s (from `@/ui`); the hub puts the space around it.
 *  - The detail mounts the footer slot only when the pass says somebody may act on it (`can.approve`, `can.reject`,
 *    `can.security_approve` or `can.security_reject` is true), and gives it the pass and a `close` function that closes the
 *    detail (the `ApproveBar`'s `onSettled` calls it). The slot is placed as the `footer` of `ModalDetail`, so it floats over
 *    the bottom of the screen, and the scroll area leaves room for it.
 */
import { useSyncExternalStore, type ComponentType } from 'react';

import type { ExitPass } from './types';

export interface HubRowsProps {
  /** The person holds `exit_pass.approve`: show "Approvals". */
  canApprove: boolean;
  /** The person holds `exit_pass.security`: show "Gate". */
  canGate: boolean;
}

export interface DetailFooterProps {
  /** The pass on screen, as the server last said it. */
  pass: ExitPass;
  /** Closes the detail. */
  close: () => void;
}

let hubRows: ComponentType<HubRowsProps> | null = null;
let detailFooter: ComponentType<DetailFooterProps> | null = null;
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

/** Registers the component that draws the hub's Approvals and Gate rows (or `null` to remove it). */
export function setHubRows(component: ComponentType<HubRowsProps> | null): void {
  if (hubRows === component) return;
  hubRows = component;
  changed();
}

/** Registers the component that draws the detail's footer (or `null` to remove it). */
export function setDetailFooter(component: ComponentType<DetailFooterProps> | null): void {
  if (detailFooter === component) return;
  detailFooter = component;
  changed();
}

/** The registered hub rows component, or null. */
export function useHubRows(): ComponentType<HubRowsProps> | null {
  return useSyncExternalStore(subscribe, () => hubRows, () => hubRows);
}

/** The registered detail footer component, or null. */
export function useDetailFooter(): ComponentType<DetailFooterProps> | null {
  return useSyncExternalStore(subscribe, () => detailFooter, () => detailFooter);
}

/** Takes both components away. For tests. */
export function resetSlots(): void {
  hubRows = null;
  detailFooter = null;
  changed();
}
