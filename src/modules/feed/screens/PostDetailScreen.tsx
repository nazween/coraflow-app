import React, { useCallback, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useIsOnline } from '@/lib/net';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  NavBar,
  OfflineBanner,
  Screen,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { FeedCard } from '../components/FeedCard';
import { FeedSkeleton } from '../components/FeedSkeleton';
import { useFeedActions } from '../compose/useFeedActions';
import { usePost } from '../hooks/useFeed';
import { leavePost } from '../navigation';
import { bindReactionClient, toggleReaction } from '../reactions';
import type { FeedItem } from '../types';

/** A post id in a route is digits only; anything else cannot be a post, so no request is made for it. */
const POST_ID = /^\d{1,12}$/;

function isForbidden(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 403 || code === 'forbidden';
}

function isGone(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 404 || code === 'not_found';
}

const OFFLINE: ErrorLike = { code: 'network' };

export interface PostDetailScreenProps {
  /** The post's id from the route: `/m/feed/post/<id>`. */
  id: string | undefined;
}

/**
 * `/m/feed/post/[id]`: one staff post with its whole text, the target of a push tap. It is a pushed screen, so it has no tab bar
 * and no global offline banner: it draws its own navigation bar with Back and its own offline cue. A post that is gone (404:
 * deleted, switched off, or not one the person may see) says so in plain words instead of an error.
 */
export function PostDetailScreen({ id }: PostDetailScreenProps) {
  const { space } = useTheme();
  const client = useQueryClient();
  const online = useIsOnline();
  const valid = typeof id === 'string' && POST_ID.test(id);
  const post = usePost(valid ? id : '0', valid);
  // The card menu, who gave a heart and Translate (task A-APP-21). A deleted post takes the person off its screen.
  const { extrasFor, overlays } = useFeedActions({ onDeleted: leavePost });

  // The outbox handler writes the server's answer to a heart into this client, also for a heart queued before a restart.
  useEffect(() => {
    bindReactionClient(client);
  }, [client]);

  const onToggleHeart = useCallback(
    (item: FeedItem) => {
      void toggleReaction(client, item);
    },
    [client],
  );

  const refresh = useCallback(async () => {
    if (valid) await post.refetch();
  }, [valid, post]);

  const item = post.data;
  const body = useMemo(() => {
    if (!valid || (post.isError && isGone(post.error))) {
      return (
        <EmptyState
          testID="feed-post-gone"
          icon="feed"
          tone="fill"
          title="This post is gone"
          message="It may have been removed, or it is not one you can see."
          action={{ label: 'Back to the feed', onPress: leavePost }}
        />
      );
    }
    // A 403 is final whatever is cached, as in the list.
    if (post.isError && isForbidden(post.error)) return <ForbiddenState testID="feed-post-forbidden" />;
    if (item !== undefined) {
      return (
        <FeedCard
          testID="feed-post-card"
          item={item}
          fullText
          onToggleHeart={onToggleHeart}
          {...extrasFor(item)}
        />
      );
    }
    if (post.isError) {
      return (
        <ErrorState
          testID="feed-post-error"
          title="Couldn't load the post"
          error={post.error as ErrorLike}
          onRetry={() => void post.refetch()}
          retrying={post.isRefetching}
        />
      );
    }
    if (post.fetchStatus === 'paused') {
      // Offline with nothing cached: the query waits for the connection, so say so instead of a skeleton that never ends.
      return <ErrorState testID="feed-post-offline" title="Couldn't load the post" error={OFFLINE} onRetry={() => void post.refetch()} />;
    }
    return <FeedSkeleton count={1} testID="feed-post-skeleton" />;
  }, [valid, post, item, onToggleHeart, extrasFor]);

  return (
    <Screen
      testID="feed-post-screen"
      onRefresh={valid ? refresh : undefined}
      navBar={<NavBar title="Post" leading={{ icon: 'chev-l', label: 'Back', onPress: leavePost }} />}
      contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.md }}
    >
      {!online ? <OfflineBanner status="offline" /> : null}
      {body}
      {overlays}
    </Screen>
  );
}
