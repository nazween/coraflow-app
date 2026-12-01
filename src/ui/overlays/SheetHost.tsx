import React, { useCallback, useEffect } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { ActionSheetLayer } from './ActionSheet';
import {
  actionStore,
  closeActionSheet,
  closeSheet,
  hostsStore,
  registerSheetHost,
  sheetStore,
  type ActionSheetAction,
} from './overlayStore';
import { SheetSurface } from './SheetSurface';
import { useStore, useStoreSelector } from './store';
import { ToastLayer } from './ToastHost';

export interface SheetHostProps {
  /**
   * The app (the navigator). Give it to hide the app from screen readers, on both platforms, while a sheet or action
   * sheet is open. Left out, the host is a sibling of the app and only iOS hides what is behind (accessibilityViewIsModal).
   */
  children?: React.ReactNode;
}

/**
 * Draws the open sheet and action sheet, and the toast, over everything. Mount it once at the root, around the navigator
 * (or after it, as a sibling), inside GestureHandlerRootView and the safe area provider, so that sheets rise above the tab
 * bar. It handles the Android back button: it closes the action sheet, then the sheet.
 *
 *   <GestureHandlerRootView style={{ flex: 1 }}>
 *     <ThemeProvider>
 *       <SheetHost>
 *         <ToastHost>
 *           <Slot />
 *         </ToastHost>
 *       </SheetHost>
 *     </ThemeProvider>
 *   </GestureHandlerRootView>
 *
 * The open entries live in a store, so Sheet, useSheet(), ActionSheet and confirm() work from any screen.
 */
export function SheetHost({ children }: SheetHostProps) {
  const sheet = useStore(sheetStore);
  const action = useStore(actionStore);
  const toastBottomOffset = useStoreSelector(hostsStore, (state) => state.toastBottomOffset);

  useEffect(() => registerSheetHost(), []);

  const sheetEntry = sheet.entry;
  const actionEntry = action.entry;
  // Stable for as long as the same sheet is open: the sheet's gestures hold on to it.
  const sheetId = sheetEntry?.id;
  const closeOpenSheet = useCallback(() => closeSheet(sheetId, true), [sheetId]);
  const sheetOpen = sheetEntry !== null && !sheet.closing;
  const actionOpen = actionEntry !== null && !action.closing;
  const covered = sheetOpen || actionOpen;

  // Android back closes the top layer and is swallowed while any layer is open; a sheet that cannot be dismissed swallows it too.
  useEffect(() => {
    if (!covered) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (actionOpen && actionEntry) {
        closeActionSheet(actionEntry.id, true);
        return true;
      }
      if (sheetOpen && sheetEntry) {
        if (sheetEntry.dismissible) closeSheet(sheetEntry.id, true);
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [covered, actionOpen, sheetOpen, actionEntry, sheetEntry]);

  // A closing action sheet takes no more presses: a second tap during its exit must not run the action again, nor cancel
  // after a choice. The store is read rather than this render's `action`, so two taps in one frame are caught too.
  const isLive = (entryId: number) => {
    const now = actionStore.get();
    return now.entry?.id === entryId && !now.closing;
  };

  const cancel = (entryId: number) => {
    if (!isLive(entryId)) return;
    closeActionSheet(entryId, true);
  };

  const choose = (entryId: number, chosen: ActionSheetAction) => {
    if (!isLive(entryId) || chosen.disabled) return;
    // The action runs first, so that confirm() settles true before the close tells it "cancelled", and so that an action
    // that opens another action sheet is not closed by this one.
    chosen.onPress?.();
    closeActionSheet(entryId, true);
  };

  const layers = (
    <>
      {sheetEntry ? (
        <SheetSurface
          key={sheetEntry.id}
          entry={sheetEntry}
          closing={sheet.closing}
          snap={sheet.snap}
          modal={!actionOpen}
          onClose={closeOpenSheet}
        />
      ) : null}
      {actionEntry ? (
        <ActionSheetLayer
          key={actionEntry.id}
          entry={actionEntry}
          closing={action.closing}
          onCancel={() => cancel(actionEntry.id)}
          onChoose={(chosen) => choose(actionEntry.id, chosen)}
        />
      ) : null}
      {/* Last, so that a toast is above a sheet: the mockup's toast layer is above its sheet layer. */}
      <ToastLayer bottomOffset={toastBottomOffset} />
    </>
  );

  if (children === undefined) return layers;

  return (
    <View style={styles.fill}>
      <View
        testID="sheet-host-app"
        style={styles.fill}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
      >
        {children}
      </View>
      {layers}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
