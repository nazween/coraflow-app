# UI media: the full-screen photo viewer

One viewer for every staff photo in the app (task Y-APP-01, owner feedback on build 210: "when clicked on images it doesn't pop up or
let me view bigger and zoomed in"). Wherever a photo shows as a thumbnail, a tap opens it here.

| Export | What it is |
|---|---|
| `PhotoViewer` | The viewer. `photos`, `index` (null while closed), `onClose`, optional `onIndexChange`, `onAnnotate`, `closeLabel`, `testID`. |
| `ViewerPhoto` | One photo: `uri` (portal path, address or local file), optional `headers`, `label`, `caption`, `markable`. |
| `photoName(index, total)` | "Photo 2 of 5" ("Photo" for a lone photo). |
| `openPhotoLabel(name)` | "Photo 2 of 5, opens full screen": the label of a thumbnail that opens the viewer. |
| `OPENS_FULL_SCREEN`, `CLOSE_PHOTO_LABEL`, `MARK_UP_LABEL`, `VIEWER_EXIT_MS` | The words and the fade-out time. |

```tsx
const [open, setOpen] = useState<number | null>(null);

<PressableScale
  accessibilityRole="imagebutton"
  accessibilityLabel={openPhotoLabel(photoName(i, photos.length))}
  onPress={() => setOpen(i)}
>
  <PortalImage uri={photo.url} contentFit="cover" accessible={false} />
</PressableScale>

<PhotoViewer
  photos={photos.map((p) => ({ uri: p.url }))}
  index={open}
  onIndexChange={setOpen}
  onClose={() => setOpen(null)}
/>
```

The viewer keeps no list. The caller owns `photos` and `index` and gives the new index back from `onIndexChange`. A caller whose list
can change while the viewer is open follows the photo by its id (as `PhotoStrip`, `EvidenceArea` and `RoomPhotos` do) and passes the
index of that photo each render: a changed `index` moves the pager there at once, with no slide, and the viewer closes when the
photo is gone (`index` null). Pass a stable `photos` array if you can (`useMemo`).

## What it does

- **Look.** A modal over the whole app: black backdrop (in both colour schemes, on purpose), the photo "contained" so the whole
  photo shows, the status bar hidden, buttons inside the safe areas, all orientations.
- **Pinch** zooms 1x to 5x about the point between the fingers, and the photo follows the fingers. **Pan** moves a zoomed photo,
  held inside the photo's edges, with a little momentum. **Double tap** zooms to 2.5x at the tap, and back.
- **Fitted photo (1x):** a sideways drag turns the page (a flick of 500 pt/s or a drag of a fifth of the width), with "2 of 5" under
  the photo; a drag **down** closes (more than 120 pt, or a flick of 900 pt/s), and the backdrop and buttons fade with the drag.
  Which of the two a drag is, is decided by its first movement. While zoomed, a drag only moves the photo.
- **Loading.** Each photo loads through `PortalImage` (the person's bearer goes with a photo on the portal and with no other host;
  a local file loads as it is). A spinner shows until it has loaded, and a "We couldn't load this photo." card with "Try again" when
  it cannot. The photo's own size, which the gestures need to keep it inside its edges, is read from the load event. The photo
  that is shown is decoded at its full size (`allowDownscaling={false}`), so a zoom shows real detail; its two neighbours keep
  expo-image's default and are shrunk to the screen, to save memory. expo-image reloads a picture (from its cache) when that changes.
- **Mark up** (only when `onAnnotate` is given, and for photos that are not `markable: false`): a button under the photo that calls
  `onAnnotate(index)`. The viewer stays open; the caller closes it when what it opens needs the screen (the audit runner closes it and
  opens its red marker).
- **A line under the photo** (`caption`): "23 Nov, 10:00 · by Alex", for the eye and read after the photo by a screen reader.

## Motion

Everything the fingers do runs on the UI thread (Gesture Handler and Reanimated worklets, `useViewerGestures.ts`); React is told
only that the page changed and that the photo was swiped away. All the sums are pure worklet functions in `zoomMath.ts`, tested
without React: `fitSize`, `maxTranslation`, `clampZoom`, `zoomAbout`, `pinchZoom`, `doubleTapZoom`, `shouldDismiss`, `dragOpacity`,
`dragScale`, `pagerPosition`, `pageAfterDrag`.

Reduce Motion: no spring and no travel. The backdrop and the photo fade in and out (200 ms, the one motion that stays), and zoom,
paging and the snap back after a short swipe down happen at once. A swipe down that closes leaves the photo where it was let go and
the fade does the rest. Normal motion uses the theme's ease with `withTiming` (260 ms), never a spring.

The three gestures are raced (`Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan))`), so a double tap never waits for a drag.
The pan takes one finger only: when a second finger lands the drag ends and the pinch takes over.

A drag chooses its way from the zoom the photo is going to (`targetScale`, set by the double tap, the pinch, the screen reader's zoom
actions and every page change), not from the zoom it has at that instant. So a drag that starts while a double tap's zoom out is
still moving turns the page or closes, and leaves the zoom out to bring the photo back to the centre; only a free pan of a photo that
stays zoomed stops the photo's movement and takes it from where it is.

## Accessibility

- The Close button is 44 pt, a button named "Close photo" (or `closeLabel`), first in the tree (so first on both platforms, drawn
  over the photo by z-index), and takes screen reader focus when the viewer opens. The viewer also announces itself ("Photo viewer.
  Photo 2 of 5"), hides what is behind it from iOS screen readers (`accessibilityViewIsModal`) and closes on the escape gesture and
  the Android back button.
- The photos are one control for a screen reader: an adjustable "Photos" whose value is "Photo 2 of 5" (or the photo's own `label`),
  paged with the adjust action (swipe up or down). It also has the actions "Zoom in" (2.5x) and "Zoom out". A lone photo is an image
  with its own label. The written count is hidden from a screen reader, which already hears it.
- The error card says "We couldn't load this photo." (a polite live region) and the control's value says "Could not load".
- Every thumbnail that opens the viewer is an `imagebutton` whose label ends "opens full screen" (use `openPhotoLabel`).

## Test ids

`testID` defaults to `photo-viewer`; its parts add `-modal`, `-backdrop`, `-close`, `-stage`, `-pager`, `-page-N`, `-image-N`
(the picture of page N), `-count`, `-caption`, `-annotate`, `-loading`, `-error`, `-retry`. Only the shown photo and its two
neighbours are drawn. The gestures are found with `getByGestureTestId("<testID>-pan" | "-pinch" | "-double-tap")`. The viewer fades
out for `VIEWER_EXIT_MS` after it is closed, so a test waits for it to leave (`waitFor`, or advance fake timers).

## Where it is used

`PhotoStrip` of the operations kit (also the audit report, action and issue photos), the audit runner's `EvidenceArea` (with Mark up),
the feed's `MediaPager`, the task's `PhotoPager` and My Room's `RoomPhotos` through `RoomPhotoViewer`.

## Notes for the next change

- A Modal is a window of its own on Android, so the viewer mounts its own `GestureHandlerRootView`. Do not remove it.
- A function called from a worklet must be a worklet itself (`'worklet'`), or it throws on the UI thread; Jest runs worklets as plain
  functions and cannot tell. `npm run check:worklets` covers parameter defaults only.
- Toasts and sheets of the app are drawn under the viewer's modal. Close the viewer before anything that shows one.
