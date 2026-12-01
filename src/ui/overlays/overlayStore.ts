import type React from 'react';
import { AccessibilityInfo, findNodeHandle } from 'react-native';

import type { IconName } from '@/ui/Icon';
import { duration } from '@/ui/theme';

import { createStore } from './store';
import { dismissToast } from './toast';

/**
 * The state of the two layers the SheetHost draws: the sheet (a panel with a grabber and content) and the action sheet
 * (a short list of choices, which is also what confirm() shows). They are separate because the action sheet rises
 * above a sheet (mockup z-index 65 against 60): a sheet can ask "Are you sure?" without closing itself.
 *
 * Each layer holds at most one entry. Presenting a second one pushes the first out and tells its owner through
 * `onClose`, so an owner that tracks `visible` in state never keeps a sheet that is no longer on screen.
 */

/** Something the opener can be: a ref to a view. Typed loosely, because refs to any native component work. */
export type OpenerRef = React.RefObject<unknown> | null | undefined;

/** How long a closing layer stays mounted to play its exit: the sheet's rise (360 ms) plus a small margin. */
export const OVERLAY_EXIT_MS = duration.sheet + 40;

/** After a layer closes, VoiceOver focus goes back to the opener this long after, once the page is readable again. */
export const FOCUS_RETURN_MS = 120;

/** Screen reader focus is moved into a sheet or action sheet once its rise is nearly done (the mockup focuses at 320 ms). */
export const FOCUS_INTO_SHEET_MS = 320;

// The pending return of focus to the opener of a layer that has just closed. A layer that opens before it runs cancels it,
// so that focus is not pulled back out of the new layer.
let focusReturn: ReturnType<typeof setTimeout> | null = null;

function clearFocusReturn() {
  if (focusReturn !== null) {
    clearTimeout(focusReturn);
    focusReturn = null;
  }
}

function returnFocusLater(opener: OpenerRef) {
  clearFocusReturn();
  focusReturn = setTimeout(() => {
    focusReturn = null;
    focusNode(opener);
  }, FOCUS_RETURN_MS);
}

/** Moves screen reader focus to the view a ref points at. A ref that points at nothing is ignored. */
export function focusNode(ref: OpenerRef): void {
  const node = ref?.current;
  if (!node) return;
  const handle = findNodeHandle(node as Parameters<typeof findNodeHandle>[0]);
  if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
}

// ------------------------------------------------------------------------------------------------ sheet

/** "fit": as tall as its content, up to the full height. "large": the full height under the status bar. */
export type SheetDetent = 'fit' | 'large';

export interface SheetEntry {
  id: number;
  title?: string;
  subtitle?: string;
  /** Detents the person can drag between, lowest first. Never empty. */
  detents: SheetDetent[];
  initialDetent: SheetDetent;
  /** False: scrim tap, swipe down, the close button and Android back do nothing. */
  dismissible: boolean;
  /** The round close button in the header. */
  closeButton: boolean;
  /** The view that opened the sheet; screen reader focus goes back to it when the sheet closes. */
  opener?: OpenerRef;
  /** What a screen reader says for the dialog when there is no title. */
  accessibilityLabel?: string;
  /** Called when the sheet is closed by the person (swipe, scrim, close button, back) or pushed out by another sheet. */
  onClose?: () => void;
  children: React.ReactNode;
}

interface SheetState {
  entry: SheetEntry | null;
  /** The exit animation is playing. The sheet is still mounted but no longer counts as open. */
  closing: boolean;
  /** A request from code to move the open sheet to a detent; `n` makes two equal requests different. */
  snap: { id: number; detent: SheetDetent; n: number } | null;
}

export const sheetStore = createStore<SheetState>({ entry: null, closing: false, snap: null });

let nextSheetId = 1;
let sheetExit: ReturnType<typeof setTimeout> | null = null;
let snapCount = 0;

export const newSheetId = () => nextSheetId++;

function clearSheetExit() {
  if (sheetExit !== null) {
    clearTimeout(sheetExit);
    sheetExit = null;
  }
}

/** Shows a sheet. A sheet that is already open is pushed out (its `onClose` runs). Closes any toast. */
export function presentSheet(entry: SheetEntry): void {
  const { entry: previous, closing } = sheetStore.get();
  clearSheetExit();
  clearFocusReturn();
  dismissToast(undefined, 'sheet');
  sheetStore.set({ entry, closing: false, snap: null });
  if (previous && !closing && previous.id !== entry.id) previous.onClose?.();
}

/** Changes what the open sheet with this id shows. Does nothing when another sheet (or none) is open. */
export function updateSheet(id: number, patch: Partial<Omit<SheetEntry, 'id'>>): void {
  const state = sheetStore.get();
  if (!state.entry || state.entry.id !== id) return;
  sheetStore.set({ ...state, entry: { ...state.entry, ...patch } });
}

/**
 * Closes the sheet with this id (or the open one when no id is given) and lets it play its exit. `notify` runs the
 * entry's `onClose`: true when the person closed it, false when its owner did by setting `visible` to false.
 */
export function closeSheet(id: number | undefined, notify: boolean): void {
  const state = sheetStore.get();
  const entry = state.entry;
  if (!entry || state.closing || (id !== undefined && entry.id !== id)) return;
  sheetStore.set({ ...state, closing: true, snap: null });
  sheetExit = setTimeout(() => {
    sheetExit = null;
    const now = sheetStore.get();
    if (now.entry?.id === entry.id) sheetStore.set({ entry: null, closing: false, snap: null });
  }, OVERLAY_EXIT_MS);
  returnFocusLater(entry.opener);
  if (notify) entry.onClose?.();
}

/** Moves the open sheet to a detent, if it has that detent. */
export function snapSheet(id: number | undefined, detent: SheetDetent): void {
  const { entry, closing } = sheetStore.get();
  if (!entry || closing || (id !== undefined && entry.id !== id) || !entry.detents.includes(detent)) return;
  sheetStore.set({ entry, closing, snap: { id: entry.id, detent, n: ++snapCount } });
}

// ------------------------------------------------------------------------------------------------ action sheet

export interface ActionSheetAction {
  label: string;
  /** Runs after the sheet has been told to close. */
  onPress?: () => void;
  /** Red label: the action deletes or ends something. */
  destructive?: boolean;
  disabled?: boolean;
  icon?: IconName;
}

export interface ActionSheetEntry {
  id: number;
  title?: string;
  message?: string;
  actions: ActionSheetAction[];
  /** The separate card at the bottom. Default "Cancel". */
  cancelLabel: string;
  opener?: OpenerRef;
  /** Called when the person cancels (the cancel row, the scrim, back) or another action sheet pushes this one out. */
  onClose?: () => void;
}

interface ActionState {
  entry: ActionSheetEntry | null;
  closing: boolean;
}

export const actionStore = createStore<ActionState>({ entry: null, closing: false });

let nextActionId = 1;
let actionExit: ReturnType<typeof setTimeout> | null = null;

export const newActionSheetId = () => nextActionId++;

function clearActionExit() {
  if (actionExit !== null) {
    clearTimeout(actionExit);
    actionExit = null;
  }
}

export function presentActionSheet(entry: ActionSheetEntry): void {
  const { entry: previous, closing } = actionStore.get();
  clearActionExit();
  clearFocusReturn();
  dismissToast(undefined, 'sheet');
  actionStore.set({ entry, closing: false });
  if (previous && !closing && previous.id !== entry.id) previous.onClose?.();
}

export function updateActionSheet(id: number, patch: Partial<Omit<ActionSheetEntry, 'id'>>): void {
  const state = actionStore.get();
  if (!state.entry || state.entry.id !== id) return;
  actionStore.set({ ...state, entry: { ...state.entry, ...patch } });
}

/**
 * Closes the action sheet with this id (or the open one) and lets it play its exit. `notify` runs `onClose`: true for a
 * cancel and after a chosen action (the SheetHost runs the action first, then closes with notify true, so confirm() has
 * already settled true when the onClose that resolves false arrives); false when the owner set `visible` to false.
 * A closing action sheet ignores presses.
 */
export function closeActionSheet(id: number | undefined, notify: boolean): void {
  const state = actionStore.get();
  const entry = state.entry;
  if (!entry || state.closing || (id !== undefined && entry.id !== id)) return;
  actionStore.set({ ...state, closing: true });
  actionExit = setTimeout(() => {
    actionExit = null;
    if (actionStore.get().entry?.id === entry.id) actionStore.set({ entry: null, closing: false });
  }, OVERLAY_EXIT_MS);
  returnFocusLater(entry.opener);
  if (notify) entry.onClose?.();
}

// ------------------------------------------------------------------------------------------------ host

interface HostsState {
  /** How many SheetHosts are mounted (one, in the app). */
  sheetHosts: number;
  /** The distance from the bottom that the mounted ToastHost asked for, or undefined for the default. */
  toastBottomOffset: number | undefined;
}

/** Which hosts are mounted. A SheetHost draws the toast layer too, so that a toast is always above a sheet. */
export const hostsStore = createStore<HostsState>({ sheetHosts: 0, toastBottomOffset: undefined });

/** The SheetHost calls this while it is mounted, so that a sheet opened with no host can say so in development. */
export function registerSheetHost(): () => void {
  hostsStore.set((state) => ({ ...state, sheetHosts: state.sheetHosts + 1 }));
  return () => {
    hostsStore.set((state) => ({ ...state, sheetHosts: Math.max(0, state.sheetHosts - 1) }));
  };
}

/** The ToastHost calls this while it is mounted, to tell the layer where to sit. */
export function registerToastHost(bottomOffset: number | undefined): () => void {
  hostsStore.set((state) => ({ ...state, toastBottomOffset: bottomOffset }));
  return () => {
    hostsStore.set((state) => ({ ...state, toastBottomOffset: undefined }));
  };
}

let warnedAboutHost = false;

/** Says once, in development, that a sheet was opened with no host to draw it (a missing mount is otherwise silent). */
export function warnIfNoHost(what: string): void {
  if (!__DEV__ || warnedAboutHost) return;
  // A moment later, so that a sheet that opens in the same commit that mounts the host is not reported.
  setTimeout(() => {
    if (warnedAboutHost || hostsStore.get().sheetHosts > 0) return;
    warnedAboutHost = true;
    console.warn(`${what} was opened but no SheetHost is mounted. Mount <SheetHost /> once at the root, inside GestureHandlerRootView.`);
  }, 0);
}

/** For tests: forgets every layer, timer and host without calling anything. */
export function resetOverlays(): void {
  clearSheetExit();
  clearActionExit();
  clearFocusReturn();
  sheetStore.set({ entry: null, closing: false, snap: null });
  actionStore.set({ entry: null, closing: false });
  hostsStore.set({ sheetHosts: 0, toastBottomOffset: undefined });
  warnedAboutHost = false;
}
