import React, { useMemo } from 'react';

import { Group, QuickActionGrid, Section, type QuickActionItem } from '@/ui';

import { tileBadgeCount, tileLabel } from '../api';
import type { QuickActionTileData } from '../types';

export const QUICK_ACTIONS_TITLE = 'Quick actions';
export const REORDER_HINT = 'Hold to reorder';
export const EDIT_LABEL = 'Edit';

export interface QuickActionsGridProps {
  /** The tiles to draw, in order: the first eight of the server's order whose module is installed. */
  tiles: readonly QuickActionTileData[];
  /** Whether the person may change the order (false while previewing another layout). */
  editable: boolean;
  onOpen: (tile: QuickActionTileData) => void;
  /** Turns on drag to reorder. Gets the drawn tiles' ids in their new order. */
  onReorder?: (order: string[]) => void;
  /** Shows an "Edit" link beside the heading. */
  onEdit?: () => void;
  /** Told while a tile is held, so the screen can stop scrolling. */
  onDragChange?: (dragging: boolean) => void;
}

/**
 * "Quick actions": the first eight tiles in four columns, in the order and with the tiles the server's GET /home gave
 * (the order saved in the cached `me` is never read). A count shows on the tile's corner; an amount, a rank or a word is
 * spoken with the tile's name ("Service Charge, $412.50") because the tile can only draw a number. Dragging and the
 * "Edit" link only exist when the Admin Home task passes their handlers and the server says the order is the
 * person's own to change.
 */
export function QuickActionsGrid({ tiles, editable, onOpen, onReorder, onEdit, onDragChange }: QuickActionsGridProps) {
  const items = useMemo<QuickActionItem[]>(
    () =>
      tiles.map((tile) => ({
        id: tile.id,
        label: tile.label,
        icon: tile.icon,
        badge: tileBadgeCount(tile.badge),
        accessibilityLabel: tileLabel(tile),
      })),
    [tiles],
  );

  if (tiles.length === 0) return null;

  const canReorder = editable && onReorder !== undefined;
  const canEdit = editable && onEdit !== undefined;

  return (
    <Group testID="home-quick-actions">
      <Section
        title={QUICK_ACTIONS_TITLE}
        aside={canReorder ? REORDER_HINT : undefined}
        action={canEdit ? { label: EDIT_LABEL, onPress: onEdit } : undefined}
      >
        <QuickActionGrid
          items={items}
          onPress={(id) => {
            const tile = tiles.find((candidate) => candidate.id === id);
            if (tile) onOpen(tile);
          }}
          onReorder={canReorder ? onReorder : undefined}
          onDragChange={canReorder ? onDragChange : undefined}
        />
      </Section>
    </Group>
  );
}
