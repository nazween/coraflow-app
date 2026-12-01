import type { IconName } from '@/ui/Icon';

import { createStore } from './store';

/** What a toast is about: a done thing (teal tick), a failure (pink alert) or a plain note. */
export type ToastTone = 'success' | 'danger' | 'info';

/** Why a toast went away, for the `onDismiss` callback. */
export type ToastDismissReason = 'timeout' | 'action' | 'manual' | 'replaced' | 'sheet';

export interface ToastAction {
  label: string;
  onPress: () => void;
  /** An icon before the label. `toast.undo` uses the undo arrow. */
  icon?: IconName;
}

export interface ToastOptions {
  message: string;
  /** Default "success". */
  tone?: ToastTone;
  /** Replaces the tone's icon. */
  icon?: IconName;
  /** A button on the toast, such as Undo. Pressing it runs `onPress` and closes the toast. */
  action?: ToastAction;
  /**
   * How long it stays, in milliseconds. Default 4000, or 5000 when it has an action (the Undo window). 0 or Infinity
   * keeps it until something else replaces it or it is dismissed.
   */
  duration?: number;
  /** Called once when it goes away, with the reason. */
  onDismiss?: (reason: ToastDismissReason) => void;
}

export interface ToastEntry extends Required<Pick<ToastOptions, 'message' | 'tone'>> {
  id: number;
  icon: IconName;
  action?: ToastAction;
  /** Milliseconds; Infinity for a toast that stays. */
  duration: number;
  onDismiss?: (reason: ToastDismissReason) => void;
}

export interface ToastHandle {
  id: number;
  /** Closes this toast, if it is still the one on screen. */
  dismiss(): void;
}

/** The mockup's toast stays 5 s; this is the Undo window of plan section 9.5 (the outbox's `notBefore`). */
export const UNDO_WINDOW_MS = 5000;
/** A toast with no button reads and goes: shorter than the Undo window. */
export const TOAST_DEFAULT_MS = 4000;

const DEFAULT_ICON: Record<ToastTone, IconName> = { success: 'check', danger: 'alert', info: 'info' };

/** The mockup removes a toast 280 ms after it starts to leave: that is how long it fades out. */
export const TOAST_EXIT_MS = 280;

interface ToastState {
  /** The toast on screen, or null. */
  current: ToastEntry | null;
  /** The toast that has just gone and is still fading out, or null. The ToastHost draws it until it is removed. */
  leaving: ToastEntry | null;
}

/** The toast on screen. Only one at a time: a new one replaces it. The ToastHost reads this. */
export const toastStore = createStore<ToastState>({ current: null, leaving: null });

let nextId = 1;
let timer: ReturnType<typeof setTimeout> | null = null;
let exitTimer: ReturnType<typeof setTimeout> | null = null;

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function clearExitTimer() {
  if (exitTimer !== null) {
    clearTimeout(exitTimer);
    exitTimer = null;
  }
}

/** Closes the toast with this id, or the current one when no id is given. Does nothing when it is already gone. */
export function dismissToast(id?: number, reason: ToastDismissReason = 'manual'): void {
  const entry = toastStore.get().current;
  if (!entry || (id !== undefined && entry.id !== id)) return;
  clearTimer();
  clearExitTimer();
  toastStore.set({ current: null, leaving: entry });
  exitTimer = setTimeout(() => {
    exitTimer = null;
    toastStore.set((state) => (state.leaving?.id === entry.id ? { ...state, leaving: null } : state));
  }, TOAST_EXIT_MS);
  entry.onDismiss?.(reason);
}

function show(options: ToastOptions): ToastHandle {
  const tone = options.tone ?? 'success';
  const requested = options.duration ?? (options.action ? UNDO_WINDOW_MS : TOAST_DEFAULT_MS);
  const duration = requested > 0 && Number.isFinite(requested) ? requested : Infinity;
  const entry: ToastEntry = {
    id: nextId++,
    message: options.message,
    tone,
    icon: options.icon ?? DEFAULT_ICON[tone],
    action: options.action,
    duration,
    onDismiss: options.onDismiss,
  };

  const previous = toastStore.get().current;
  clearTimer();
  clearExitTimer();
  // A toast that replaces another does not wait for the old one to fade: it takes its place at once.
  toastStore.set({ current: entry, leaving: null });
  if (Number.isFinite(duration)) timer = setTimeout(() => dismissToast(entry.id, 'timeout'), duration);
  previous?.onDismiss?.('replaced');
  return { id: entry.id, dismiss: () => dismissToast(entry.id, 'manual') };
}

/**
 * Shows a toast: a lagoon pill above the tab bar with an icon, one sentence and, if you give one, a button. One toast
 * at a time: a new one replaces the one on screen, and opening a sheet closes it. It is announced to screen readers.
 *
 *   toast({ message: 'Saved' });
 *   toast({ message: "Couldn't save. Check your connection.", tone: 'danger' });
 *   toast.undo('Approved', () => outbox.cancel(id));   // 5 s, with an Undo button
 */
export const toast = Object.assign(show, {
  /** A toast with an Undo button that stays for the 5 s Undo window. `onUndo` runs when it is pressed. */
  undo(message: string, onUndo: () => void, options: Omit<ToastOptions, 'message' | 'action'> = {}): ToastHandle {
    return show({ duration: UNDO_WINDOW_MS, ...options, message, action: { label: 'Undo', icon: 'undo', onPress: onUndo } });
  },
  /** Closes the toast on screen, if any. */
  dismiss(): void {
    dismissToast(undefined, 'manual');
  },
});

/** For tests: forgets the toast on screen and its timer without calling anything. */
export function resetToasts(): void {
  clearTimer();
  clearExitTimer();
  toastStore.set({ current: null, leaving: null });
}
