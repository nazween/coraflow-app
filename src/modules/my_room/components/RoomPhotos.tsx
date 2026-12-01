import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';

import { PHOTO_TILE } from '@/features/opskit';
import { usePortalImageSources } from '@/lib/api';
import { Card, PressableScale, Row, Text, openPhotoLabel, useTheme } from '@/ui';

import { NO_PHOTOS_MESSAGE, NO_PHOTOS_TITLE, photoCaption, photoLabel } from '../format';
import type { RoomPhoto } from '../types';
import { RoomPhotoViewer } from './RoomPhotoViewer';

export interface RoomPhotosProps {
  photos: readonly RoomPhoto[];
  /** The clock in epoch milliseconds (tests pass one). Default: the real clock. */
  now?: number;
}

/** Which photo is open, full screen. */
interface OpenPhoto {
  /** The server's id of the photo: in a new list the same place can be another picture, the id cannot. */
  id: string;
  /** Where its tile sat in the list when it was opened (from 0): the place focus goes back to when the photo is gone. */
  at: number;
}

/** Moves screen reader focus to a tile, when it has a native view (it has none in a test renderer). */
function focusTile(node: View | null): void {
  const handle = findNodeHandle(node);
  if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
}

/**
 * The photos of the room as a strip of square tiles (drawn by expo-image, the same size as the operations kit's PhotoStrip),
 * in the order of the server, newest first. Under each tile the day it was added and how long it stays, for the eye only: the
 * tile's label already says both, and that it opens full screen. A tile is an image button of at least 44 pt that opens that photo
 * full screen in the shared photo viewer (`RoomPhotoViewer`: pinch and double-tap zoom, a swipe to the other photos of the room);
 * when the view closes, screen reader focus goes back to the tile of the photo that was shown. With no photo, the card says so
 * instead of being empty.
 *
 * The open photo is followed by its id, never by its place in the list: the room is read again while the viewer is open (the
 * screen stays mounted under it), and a new list puts a newer photo in front, or goes without the one that is open. So the viewer
 * keeps showing the picture that was opened, and when that photo is gone it closes for good.
 *
 * The strip is drawn here rather than by the kit's `PhotoStrip`, since each tile has its own caption (the day and the expiry) and
 * the open photo is followed by its id; it keeps the kit's tile size, corners, fill and caption.
 */
export function RoomPhotos({ photos, now }: RoomPhotosProps) {
  const { color, radius, space } = useTheme();
  // The tile of each photo, by the photo's id (for the focus return).
  const tiles = useRef(new Map<string, View>());
  const [open, setOpen] = useState<OpenPhoto | null>(null);
  // Where the open photo sits in the list of this render: -1 when none is open, and when it is no longer in the room.
  const openIndex = open === null ? -1 : photos.findIndex((photo) => photo.id === open.id);
  // The open photo is gone from a new list (it expired, or it was removed): the viewer closes for good, so that a later list
  // does not open it again. Its state is put right while rendering, which is how React wants state that no longer fits the data.
  if (open !== null && openIndex < 0) setOpen(null);

  // The photo that was open in the last committed render.
  const lastOpen = useRef<OpenPhoto | null>(null);

  // When the open photo went away with a new list, screen reader focus goes to the tile that sits where it was. (When the
  // person closes the viewer, `close` sends it to the tile of the photo that was shown.)
  useEffect(() => {
    const before = lastOpen.current;
    lastOpen.current = open;
    if (before === null || open !== null || photos.some((photo) => photo.id === before.id)) return;
    const neighbour = photos[Math.min(before.at, photos.length - 1)];
    focusTile(neighbour ? (tiles.current.get(neighbour.id) ?? null) : null);
  }, [open, photos]);

  const close = useCallback(() => {
    focusTile(open === null ? null : (tiles.current.get(open.id) ?? null));
    setOpen(null);
  }, [open]);

  // The room's photos are files on the portal, which serves files to signed-in people only: each is loaded with the person's bearer.
  const sources = usePortalImageSources(photos.map((photo) => photo.url));

  if (photos.length === 0) {
    return (
      <Card>
        <Row
          testID="my-room-no-photos"
          icon="camera"
          title={NO_PHOTOS_TITLE}
          subtitle={NO_PHOTOS_MESSAGE}
          accessibilityLabel={`${NO_PHOTOS_TITLE}. ${NO_PHOTOS_MESSAGE}`}
        />
      </Card>
    );
  }

  return (
    <>
      <Card padded>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.md }}
          testID="my-room-photos"
        >
          {photos.map((photo, index) => {
            const caption = photoCaption(photo, now);
            return (
              <View key={photo.id} style={{ width: PHOTO_TILE }}>
                <PressableScale
                  ref={(node) => {
                    if (node) tiles.current.set(photo.id, node);
                    else tiles.current.delete(photo.id);
                  }}
                  testID={`my-room-photo-${photo.id}`}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={openPhotoLabel(photoLabel(photo, index, photos.length, now))}
                  onPress={() => setOpen({ id: photo.id, at: index })}
                  style={{
                    width: PHOTO_TILE,
                    height: PHOTO_TILE,
                    borderRadius: radius.tile,
                    backgroundColor: color.fill,
                    overflow: 'hidden',
                  }}
                >
                  {sources[index] ? (
                    <Image
                      testID={`my-room-photo-image-${photo.id}`}
                      source={sources[index]}
                      contentFit="cover"
                      transition={150}
                      accessible={false}
                      accessibilityIgnoresInvertColors
                      style={{ width: PHOTO_TILE, height: PHOTO_TILE }}
                    />
                  ) : null}
                </PressableScale>
                {caption !== '' ? (
                  // The tile's label says the same day and expiry, so a screen reader must not stop on the caption as well.
                  <Text
                    role="caption"
                    tone="muted"
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{ marginTop: space.xs }}
                  >
                    {caption}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </Card>
      {/* Always there: the viewer draws nothing until it is given an index, and it fades out when it is given none. */}
      <RoomPhotoViewer
        photos={photos}
        index={openIndex >= 0 ? openIndex : null}
        now={now}
        onClose={close}
        onStep={(to) => setOpen(photos[to] ? { id: photos[to].id, at: to } : null)}
      />
    </>
  );
}
