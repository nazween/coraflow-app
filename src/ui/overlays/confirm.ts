import { newActionSheetId, presentActionSheet, warnIfNoHost, type OpenerRef } from './overlayStore';

export interface ConfirmOptions {
  /** A heading line: "Delete this post?". */
  title?: string;
  /** The sentence that says what will happen. */
  message?: string;
  /** The words on the action. Default "Confirm"; name the act: "Delete", "Sign out". */
  confirmLabel?: string;
  /** Default "Cancel". */
  cancelLabel?: string;
  /** Red label: the action deletes or ends something. */
  destructive?: boolean;
  /** The control that asked; screen reader focus returns to it when the sheet closes. */
  opener?: OpenerRef;
}

/**
 * Asks a yes or no question in an action sheet and resolves true when the person confirms. Cancel, a tap on the scrim,
 * the Android back button or another confirm() opening on top all resolve false, so the promise always settles.
 *
 *   if (await confirm({ title: 'Sign out?', message: 'PIN unlock stops working here.', confirmLabel: 'Sign out', destructive: true })) {
 *     await signOut();
 *   }
 *
 * Needs the SheetHost to be mounted (the app shell does that once).
 */
export function confirm(options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    warnIfNoHost('confirm()');
    presentActionSheet({
      id: newActionSheetId(),
      title: options.title,
      message: options.message,
      cancelLabel: options.cancelLabel ?? 'Cancel',
      opener: options.opener,
      actions: [
        {
          label: options.confirmLabel ?? 'Confirm',
          destructive: options.destructive,
          onPress: () => resolve(true),
        },
      ],
      // Runs for Cancel, the scrim and back, and when another action sheet pushes this one out. A promise settles once, so
      // it does no harm after the action has resolved true.
      onClose: () => resolve(false),
    });
  });
}
