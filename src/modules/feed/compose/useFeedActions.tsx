import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isNonLatin } from '@/lib/format';
import { useCan } from '@/lib/modules';
import { GlassButton, confirm, emitScrollToTop } from '@/ui';

import type { CardExtras } from '../components/types';
import type { FeedItem } from '../types';

import { ComposeSheet } from './ComposeSheet';
import { EditPostSheet } from './EditPostSheet';
import { bindComposeClient, requestPostDelete, requestPostEdit } from './outbox';
import { PostMenu, hasMenu } from './PostMenu';
import { ReactorsSheet } from './ReactorsSheet';
import { TranslateLink } from './TranslateLink';

export const DELETE_TITLE = 'Delete this post?';
export const DELETE_MESSAGE = 'It will be removed for everyone. This can’t be undone.';

export interface FeedActionsOptions {
  /** Adds the "New post" button and its sheet (the Feed tab). The post screen leaves it out. Default false. */
  compose?: boolean;
  /** Called after a post was deleted (the post screen leaves itself here). The card is already out of the list. */
  onDeleted?: () => void;
}

export interface FeedActions {
  /** The optional props of a card, for this entry: the menu only when the server says the person can edit or delete it. */
  extrasFor: (item: FeedItem) => CardExtras;
  /** The "New post" glass button for the navigation bar: null without `feed.post`, and on the post screen. */
  headerRight: React.ReactNode;
  /** The sheets (compose, edit, hearts, menu). They draw nothing in place; render them once beside the list. */
  overlays: React.ReactNode;
}

/**
 * Everything a Feed screen needs to act on a card (FEED-03, 04, 05, 07, 08), in one hook, so that the two screens (the tab and
 * the post screen) fill the cards' optional props the same way:
 *
 *   const actions = useFeedActions({ compose: true });
 *   <NavBar trailing={actions.headerRight} />  <Card {...actions.extrasFor(item)} />  {actions.overlays}
 *
 * The functions it hands out keep their identity, so a card does not render again because a sheet opened.
 */
export function useFeedActions(options: FeedActionsOptions = {}): FeedActions {
  const client = useQueryClient();
  const canPost = useCan('feed.post');
  const [composeOpen, setComposeOpen] = useState(false);
  const [menuItem, setMenuItem] = useState<FeedItem | null>(null);
  const [editItem, setEditItem] = useState<FeedItem | null>(null);
  const [reactorsItem, setReactorsItem] = useState<FeedItem | null>(null);
  const newPostRef = useRef<View>(null);

  // The handlers of the outbox write into this client; the watcher keeps an unanswered edit or delete on top of reads.
  useEffect(() => {
    bindComposeClient(client);
  }, [client]);

  // The newest callbacks, read when an action finishes, so the functions below never change.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const onEdit = useCallback((item: FeedItem) => setEditItem(item), []);

  const onDelete = useCallback(
    async (item: FeedItem) => {
      const yes = await confirm({ title: DELETE_TITLE, message: DELETE_MESSAGE, confirmLabel: 'Delete post', destructive: true });
      if (!yes) return;
      const entry = await requestPostDelete(client, item);
      if (entry !== null) latest.current.onDeleted?.();
    },
    [client],
  );

  const onSave = useCallback(
    (item: FeedItem, text: string) => {
      void requestPostEdit(client, item, text);
    },
    [client],
  );

  const onMenu = useCallback((item: FeedItem) => setMenuItem(item), []);
  const onShowReactors = useCallback((item: FeedItem) => setReactorsItem(item), []);
  const renderBelowText = useCallback((item: FeedItem) => (isNonLatin(item.text) ? <TranslateLink item={item} /> : null), []);

  const closeMenu = useCallback(() => setMenuItem(null), []);
  const closeEdit = useCallback(() => setEditItem(null), []);
  const closeReactors = useCallback(() => setReactorsItem(null), []);
  const closeCompose = useCallback(() => setComposeOpen(false), []);
  const openCompose = useCallback(() => setComposeOpen(true), []);
  // A new post is at the top of the list: take the list there.
  const afterPosted = useCallback(() => emitScrollToTop('feed'), []);

  // Two fixed sets of props: the same objects every render, so a memoised card is not drawn again for nothing.
  const withMenu = useMemo<CardExtras>(() => ({ onMenu, onShowReactors, renderBelowText }), [onMenu, onShowReactors, renderBelowText]);
  const withoutMenu = useMemo<CardExtras>(() => ({ onShowReactors, renderBelowText }), [onShowReactors, renderBelowText]);
  const extrasFor = useCallback((item: FeedItem) => (hasMenu(item) ? withMenu : withoutMenu), [withMenu, withoutMenu]);

  const compose = options.compose === true;
  const headerRight =
    compose && canPost ? (
      <GlassButton ref={newPostRef} testID="feed-new-post" icon="plus" accessibilityLabel="New post" onPress={openCompose} />
    ) : null;

  const overlays = (
    <>
      {compose && canPost ? <ComposeSheet visible={composeOpen} onClose={closeCompose} onPosted={afterPosted} opener={newPostRef} /> : null}
      <PostMenu item={menuItem} onClose={closeMenu} onEdit={onEdit} onDelete={(item) => void onDelete(item)} />
      <EditPostSheet item={editItem} onClose={closeEdit} onSave={onSave} />
      <ReactorsSheet item={reactorsItem} onClose={closeReactors} />
    </>
  );

  return { extrasFor, headerRight, overlays };
}
