/** The words a photo that opens full screen says to a screen reader. One place, so every surface says it the same way. */

/** The end of the label of every photo that opens the viewer: "Photo 2 of 5, opens full screen". */
export const OPENS_FULL_SCREEN = 'opens full screen';

/** What the viewer's Close button is called. */
export const CLOSE_PHOTO_LABEL = 'Close photo';

/** "Photo 2 of 5" for the 2nd of 5 (index from 0), and just "Photo" when it is the only one. */
export function photoName(index: number, total: number): string {
  return total > 1 ? `Photo ${index + 1} of ${total}` : 'Photo';
}

/** The label of a thumbnail that opens the viewer: its own name (default "Photo 2 of 5") and then that it opens full screen. */
export function openPhotoLabel(name: string): string {
  return `${name}, ${OPENS_FULL_SCREEN}`;
}
