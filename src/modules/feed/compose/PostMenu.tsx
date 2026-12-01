import React from 'react';

import { ActionSheet, type ActionSheetAction } from '@/ui';

import type { FeedItem } from '../types';

export interface PostMenuProps {
  /** The entry whose menu is open. Null closes it. */
  item: FeedItem | null;
  /** The sheet went away (Cancel, the scrim, back, or an action ran). */
  onClose: () => void;
  onEdit: (item: FeedItem) => void;
  onDelete: (item: FeedItem) => void;
}

/** Whether an entry has anything behind its menu: the server says what the person may do in `can` (the screens ask this before they show "more"). */
export function hasMenu(item: Pick<FeedItem, 'can'>): boolean {
  return item.can.edit || item.can.delete;
}

/** The actions an entry offers, from `item.can`: "Edit post" only when it can be edited, "Delete post" only when it can be deleted. */
export function menuActions(item: FeedItem, onEdit: (item: FeedItem) => void, onDelete: (item: FeedItem) => void): ActionSheetAction[] {
  const actions: ActionSheetAction[] = [];
  if (item.can.edit) actions.push({ label: 'Edit post', icon: 'pencil', onPress: () => onEdit(item) });
  if (item.can.delete) actions.push({ label: 'Delete post', destructive: true, onPress: () => onDelete(item) });
  return actions;
}

/**
 * The card's menu (FEED-04, FEED-05): an action sheet with "Edit post" and "Delete post", each only when the server's
 * `can` says the person may. The server decides again when the write arrives; this only hides what would be refused.
 */
export function PostMenu({ item, onClose, onEdit, onDelete }: PostMenuProps) {
  const actions = item !== null ? menuActions(item, onEdit, onDelete) : [];
  return <ActionSheet visible={item !== null && actions.length > 0} onClose={onClose} title="Post options" actions={actions} />;
}
