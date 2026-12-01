import React, { useMemo } from 'react';

import { PhotoViewer, type ViewerPhoto } from '@/ui';

import { photoCredit } from '../format';
import type { RoomPhoto } from '../types';

export interface RoomPhotoViewerProps {
  photos: readonly RoomPhoto[];
  /** Which photo is open (from 0), or null while the viewer is closed. */
  index: number | null;
  /** The clock in epoch milliseconds (for the year of a date). Default: the real clock. */
  now?: number;
  /** Close was asked for: the Close button, a swipe down, or the Android back button. */
  onClose: () => void;
  /** Show another photo of the room: the index it moves to. */
  onStep: (to: number) => void;
}

/** A photo of the room as a screen reader hears it. */
export function viewerLabel(index: number, total: number): string {
  return `Room photo ${index + 1} of ${total}`;
}

/**
 * One photo of the room, full screen: the same viewer as every photo of the app (`PhotoViewer` of the UI kit: pinch and double-tap
 * zoom, a swipe sideways to the other photos of the room with "2 of 3", a swipe down or the Close button to close). Under the
 * photo, when it was taken and by whom (`photoCredit`), written for the eye and read after the photo by a screen reader, which also
 * hears "Room photo 2 of 3" and pages with its adjust action.
 *
 * The parent keeps `index`, follows the photo that was opened by its id (a new list can put another photo at that place) and
 * returns screen reader focus to the tile that opened the viewer; this component only maps the room's photos to the viewer's.
 */
export function RoomPhotoViewer({ photos, index, now, onClose, onStep }: RoomPhotoViewerProps) {
  const items = useMemo<ViewerPhoto[]>(
    () =>
      photos.map((photo, position) => {
        const credit = photoCredit(photo, now);
        return { uri: photo.url, label: viewerLabel(position, photos.length), caption: credit === '' ? undefined : credit };
      }),
    [photos, now],
  );
  return <PhotoViewer photos={items} index={index} onIndexChange={onStep} onClose={onClose} testID="my-room-viewer" />;
}
