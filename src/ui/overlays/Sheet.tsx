import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';

import {
  closeSheet,
  newSheetId,
  presentSheet,
  sheetStore,
  snapSheet,
  updateSheet,
  warnIfNoHost,
  type OpenerRef,
  type SheetDetent,
  type SheetEntry,
} from './overlayStore';
import { useStoreSelector } from './store';

export type { SheetDetent, OpenerRef } from './overlayStore';

/** The detents a sheet has unless it says otherwise: as tall as its content, and the full height. */
export const DEFAULT_DETENTS: readonly SheetDetent[] = ['fit', 'large'];

export interface SheetOptions {
  /** The title in the display face. */
  title?: string;
  /** The line under the title. */
  subtitle?: string;
  /**
   * The heights the person can drag the sheet between. "fit" is as tall as the content (at most the full height) and
   * "large" is the full height under the status bar. Default both; give one to stop the resizing.
   */
  detents?: readonly SheetDetent[];
  /** Where it opens. Default: the first of `detents`. */
  initialDetent?: SheetDetent;
  /**
   * Default true. False for a step the person must finish (a forced PIN): the scrim, the swipe, the close button and
   * the Android back button then do nothing, and the sheet springs back when dragged down.
   */
  dismissible?: boolean;
  /** The round close button in the header. Default true when the sheet is dismissible. */
  closeButton?: boolean;
  /**
   * A ref to the control that opened the sheet. When the sheet closes, screen reader focus goes back to it. Without
   * it, the system chooses where focus lands.
   */
  opener?: OpenerRef;
  /** What a screen reader calls the dialog when it has no title. */
  accessibilityLabel?: string;
}

export interface SheetProps extends SheetOptions {
  visible: boolean;
  /**
   * The person closed the sheet (swipe down, scrim, close button, back), or another sheet took its place. Set `visible`
   * to false here. Closing the sheet by setting `visible` to false yourself does not call this.
   */
  onClose: () => void;
  children?: React.ReactNode;
}

/** A sheet's options in the form the store keeps: detents in order and deduplicated, an initial detent that exists. */
export function normalizeSheet(options: SheetOptions): Pick<SheetEntry, 'detents' | 'initialDetent' | 'dismissible' | 'closeButton'> {
  const wanted = options.detents && options.detents.length > 0 ? options.detents : DEFAULT_DETENTS;
  const detents = (['fit', 'large'] as const).filter((detent) => wanted.includes(detent));
  const initialDetent = options.initialDetent && detents.includes(options.initialDetent) ? options.initialDetent : detents[0];
  const dismissible = options.dismissible ?? true;
  return { detents, initialDetent, dismissible, closeButton: dismissible && (options.closeButton ?? true) };
}

/**
 * A panel that rises from the bottom over everything, including the tab bar, with a grabber, a title and a close
 * button. It renders nothing where you put it: its content is drawn by the SheetHost at the root of the app, so it
 * sits above the tab bar and the navigator.
 *
 *   <Sheet visible={open} onClose={() => setOpen(false)} title="Reject this exit pass?" opener={buttonRef}>
 *     ...content...
 *   </Sheet>
 *
 * One sheet is open at a time: opening another closes the first (its `onClose` runs). Opening a sheet closes the toast.
 * The content is rendered by the host, so React context that only your screen provides (a form provider, say) does not
 * reach it: put the provider inside the Sheet's children. Context from the root (theme, auth, queries) does.
 */
export function Sheet({ visible, onClose, children, ...options }: SheetProps) {
  const idRef = useRef(0);
  const presented = useRef(false);
  // The newest props, read by the effects below, so the store never holds a stale closure.
  const latest = useRef({ onClose, children, options });
  useEffect(() => {
    latest.current = { onClose, children, options };
  });

  const entryOf = (): SheetEntry => ({
    id: idRef.current,
    title: latest.current.options.title,
    subtitle: latest.current.options.subtitle,
    opener: latest.current.options.opener,
    accessibilityLabel: latest.current.options.accessibilityLabel,
    onClose: () => latest.current.onClose(),
    children: latest.current.children,
    ...normalizeSheet(latest.current.options),
  });

  useEffect(() => {
    if (visible) {
      idRef.current = newSheetId();
      presented.current = true;
      warnIfNoHost('A sheet');
      presentSheet(entryOf());
    } else if (presented.current) {
      presented.current = false;
      closeSheet(idRef.current, false);
    }
  }, [visible]);

  // Closing for good when the owner goes away.
  useEffect(
    () => () => {
      if (presented.current) closeSheet(idRef.current, false);
    },
    [],
  );

  // Every render while open: the content may have changed (a form's state, a list that loaded).
  useEffect(() => {
    if (visible && presented.current) {
      const { id: _id, ...patch } = entryOf();
      updateSheet(idRef.current, patch);
    }
  });

  return null;
}

/** What the sheet that a piece of content sits in, or the open sheet, can do. */
export interface SheetApi {
  /** Opens a sheet from code. Returns its id. */
  present(options: SheetOptions & { onClose?: () => void; children: React.ReactNode }): number;
  /** Closes this sheet (when called inside one) or the open one. Its `onClose` runs, as when the person closes it. */
  dismiss(): void;
  /** Moves this sheet (or the open one) to a detent it has. */
  snapTo(detent: SheetDetent): void;
  /** A sheet is open: this one when called inside a sheet, otherwise any. */
  readonly isOpen: boolean;
}

/** Set by the host around each sheet's content, so that useSheet() inside it knows which sheet it belongs to. */
export const SheetContext = createContext<number | null>(null);

/**
 * Opens and closes sheets from code, and lets content inside a sheet close it or resize it.
 *
 *   const sheet = useSheet();
 *   sheet.present({ title: 'Add a passkey', children: <AddPasskey /> });
 *   // inside AddPasskey:  const { dismiss, snapTo } = useSheet();  snapTo('large');  dismiss();
 */
export function useSheet(): SheetApi {
  const own = useContext(SheetContext);
  // Only the yes or no is subscribed to. Whoever renders a <Sheet> also calls this hook, and the Sheet updates the store on
  // every render: following the whole store would render the owner again for each of those updates, without end.
  const isOpen = useStoreSelector(
    sheetStore,
    (state) => state.entry !== null && !state.closing && (own === null || state.entry.id === own),
  );

  return useMemo<SheetApi>(
    () => ({
      present({ children, onClose, ...options }) {
        const id = newSheetId();
        warnIfNoHost('A sheet');
        presentSheet({
          id,
          title: options.title,
          subtitle: options.subtitle,
          opener: options.opener,
          accessibilityLabel: options.accessibilityLabel,
          onClose,
          children,
          ...normalizeSheet(options),
        });
        return id;
      },
      dismiss: () => closeSheet(own ?? undefined, true),
      snapTo: (detent) => snapSheet(own ?? undefined, detent),
      isOpen,
    }),
    [own, isOpen],
  );
}
