import React from 'react';
import { View } from 'react-native';

import { relativeTime } from '@/lib/format';
import { useApiQuery, type CursorPageMeta } from '@/lib/query';
import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  Row,
  Sheet,
  SkeletonRow,
  Text,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { heartsText } from '../items';
import { feedKeys } from '../keys';
import type { FeedItem } from '../types';

import { getReactors, type ReactorsPage } from './api';

const OFFLINE: ErrorLike = { code: 'network' };

export interface ReactorsSheetProps {
  /** The entry whose hearts are listed. Null closes the sheet. */
  item: FeedItem | null;
  onClose: () => void;
}

/**
 * Who gave a heart (FEED-07): a sheet that rises from the count under a card. It reads `GET /feed/items/{key}/reactors` each
 * time it opens (the list is not kept on the phone: it is people's names, and it changes with every heart) and shows the
 * people with their picture, name, department and how long ago.
 */
export function ReactorsSheet({ item, onClose }: ReactorsSheetProps) {
  return (
    <Sheet
      visible={item !== null}
      onClose={onClose}
      title="Hearts"
      subtitle={item !== null && item.reactions.count > 0 ? heartsText(item.reactions.count) : undefined}
      accessibilityLabel="Who gave a heart"
    >
      {item !== null ? <ReactorsList itemKey={item.key} /> : null}
    </Sheet>
  );
}

function ReactorsList({ itemKey }: { itemKey: string }) {
  const { space } = useTheme();
  const query = useApiQuery<ReactorsPage, CursorPageMeta, ReactorsPage>(
    feedKeys.custom('reactors', itemKey),
    async ({ signal }) => ({ data: await getReactors(itemKey, signal) }),
    // People's names: never written to the phone's disk, and read again at every opening.
    { persist: false, staleTime: 0, gcTime: 60_000, select: (page) => page.data },
  );

  const people = query.data?.people;
  // The server lists at most 100 people; past that, say how many more there are instead of ending the list in silence.
  const more = query.data?.total != null && people !== undefined ? query.data.total - people.length : 0;
  let body: React.ReactNode;
  if (people !== undefined) {
    body =
      people.length === 0 ? (
        <EmptyState
          testID="feed-reactors-empty"
          icon="heart"
          tone="fill"
          title="No hearts yet"
          message="When someone gives this a heart, they will appear here."
        />
      ) : (
        <View style={{ gap: space.sm }}>
          <Card testID="feed-reactors-list">
            {people.map((person) => (
              <Row
                key={person.id}
                testID={`feed-reactor-${person.id}`}
                title={person.name}
                subtitle={person.department ?? undefined}
                value={relativeTime(person.reacted_at) || undefined}
                leading={<Avatar name={person.name} uri={person.avatar_url} size={44} />}
                separatorInset={72}
              />
            ))}
          </Card>
          {more > 0 ? (
            <Text testID="feed-reactors-more" role="caption" tone="muted" style={{ paddingHorizontal: space.md }}>
              {more === 1 ? 'And 1 more person' : `And ${more} more people`}
            </Text>
          ) : null}
        </View>
      );
  } else if (query.isError) {
    body = (
      <ErrorState
        testID="feed-reactors-error"
        title="Couldn't load the hearts"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isRefetching}
      />
    );
  } else if (query.fetchStatus === 'paused') {
    // Offline with nothing to show: the query waits for the connection, so say so instead of a skeleton that never ends.
    body = <ErrorState testID="feed-reactors-offline" title="Couldn't load the hearts" error={OFFLINE} onRetry={() => void query.refetch()} />;
  } else {
    body = <SkeletonRow testID="feed-reactors-loading" count={3} leading="circle" lines={2} card accessibilityLabel="Loading the hearts" />;
  }

  return <View style={{ paddingHorizontal: space.lg, paddingBottom: space.lg }}>{body}</View>;
}
