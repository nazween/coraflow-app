import React, { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PressableScale, Section, Skeleton, useTheme } from '@/ui';

import { shorten } from '../items';
import type { InstagramTile } from '../types';

import { FeedImage, hasImageFailed } from './FeedImage';

/** A tile is a 96 pt square with rounded corners; the strip scrolls sideways under the heading. */
const TILE = 96;

export interface InstagramStripProps {
  tiles: readonly InstagramTile[];
  /** True while the first read is on its way and nothing is cached: the strip shows placeholders of its own size. */
  loading?: boolean;
  /** A tile was pressed: the caller opens its permalink in the system browser. */
  onOpen: (tile: InstagramTile) => void;
  testID?: string;
}

/**
 * The Instagram strip (FEED-02): the newest posts as square thumbnails in a row under an "Instagram" heading. A tile opens
 * its post outside the app. A tile with no permalink opens nothing, so it is left out; with no tile at all (and nothing
 * loading) the whole strip is hidden.
 *
 * Instagram's picture links expire, and an expired one answers 403. A tile whose picture cannot load (no address, or the
 * load failed) keeps its place and shows the Instagram mark, and still opens its post. When no tile has a picture that
 * loads, the strip is hidden altogether, so the heading never sits over a row of empty tiles. The failed addresses are
 * remembered for the life of the app (FeedImage's memory), so the strip stays hidden when it is drawn again (the filter
 * goes to Staff and back) instead of showing its heading over empty tiles while they fail once more. Its own set adds the
 * failures while the phone was offline, for as long as it is on the screen. A fresh link from the server is tried again.
 */
export function InstagramStrip({ tiles, loading = false, onOpen, testID = 'feed-instagram' }: InstagramStripProps) {
  const { color, space, radius } = useTheme();
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set<string>());
  const markFailed = useCallback((uri: string) => setFailed((before) => (before.has(uri) ? before : new Set(before).add(uri))), []);

  const openable = tiles.filter((tile) => tile.permalink !== null);
  const anyPicture = openable.some((tile) => tile.image_url !== null && !failed.has(tile.image_url) && !hasImageFailed(tile.image_url));
  if (openable.length > 0 ? !anyPicture : !loading) return null;

  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <Section title="Instagram" style={{ paddingHorizontal: space.gutter }} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.sm }}
      >
        {openable.length === 0
          ? [0, 1, 2].map((index) => <Skeleton key={index} width={TILE} height={TILE} radius={radius.seg} />)
          : openable.map((tile) => {
              const caption = shorten(tile.caption);
              return (
                <PressableScale
                  key={tile.id}
                  testID={`${testID}-tile-${tile.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={caption === '' ? 'Instagram post' : `Instagram post: ${caption}`}
                  accessibilityHint="Opens the post outside the app"
                  onPress={() => onOpen(tile)}
                  style={{
                    width: TILE,
                    height: TILE,
                    borderRadius: radius.seg,
                    overflow: 'hidden',
                    backgroundColor: color.fill,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FeedImage
                    testID={`${testID}-tile-${tile.id}-image`}
                    uri={tile.image_url}
                    fallback="instagram"
                    width={TILE}
                    height={TILE}
                    glyphSize={28}
                    onFail={markFailed}
                  />
                </PressableScale>
              );
            })}
      </ScrollView>
    </View>
  );
}
