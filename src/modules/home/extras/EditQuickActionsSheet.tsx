import React, { useMemo } from 'react';
import { View } from 'react-native';

import { Sheet, Text, useTheme } from '@/ui';

import type { QuickActionTileData } from '../types';
import { ReorderList, type ReorderItem } from './ReorderList';

export const EDIT_SHEET_TITLE = 'Edit quick actions';
export const EDIT_SHEET_SUBTITLE = 'Hold the grip and drag a row, or use the actions on each row.';
export const NOT_ON_HOME = 'Not shown on Home';

export interface EditQuickActionsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Every tile the person can use, in their order (not just the ones Home draws). */
  tiles: readonly QuickActionTileData[];
  /** How many tiles Home draws: the first of the list. The rest say so on their row. */
  homeLimit: number;
  /** Called with the ids of the tiles in their new order, as the list shows them. */
  onReorder: (order: string[]) => void;
}

/**
 * "Edit" under Quick actions: a large sheet that lists every tile with a drag handle on each row, and "Move up" / "Move down"
 * actions for a screen reader. The new order shows at once in the list and on Home, and is saved through the outbox (see
 * quickActions.ts). The first tiles are the ones Home draws; a row past them says "Not shown on Home".
 */
export function EditQuickActionsSheet({ visible, onClose, tiles, homeLimit, onReorder }: EditQuickActionsSheetProps) {
  const { space } = useTheme();
  const items = useMemo<ReorderItem[]>(
    () => tiles.map((tile, index) => ({ id: tile.id, label: tile.label, icon: tile.icon, note: index >= homeLimit ? NOT_ON_HOME : undefined })),
    [tiles, homeLimit],
  );

  return (
    <Sheet visible={visible} onClose={onClose} title={EDIT_SHEET_TITLE} subtitle={EDIT_SHEET_SUBTITLE} detents={['large']}>
      <View testID="home-edit-sheet" style={{ paddingBottom: space.xl }}>
        {items.length === 0 ? (
          <Text role="body" tone="muted">
            There are no quick actions to arrange.
          </Text>
        ) : (
          <ReorderList items={items} onReorder={onReorder} />
        )}
      </View>
    </Sheet>
  );
}
