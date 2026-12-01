import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, View, findNodeHandle, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { isDenied, isPicked, pickImage, type PickedImage } from '@/lib/files';
import {
  ActionSheet,
  Icon,
  LinkButton,
  PhotoViewer,
  PressableScale,
  Spinner,
  Text,
  confirm,
  haptic,
  openPhotoLabel,
  photoName,
  toast,
  useTheme,
  type ViewerPhoto,
} from '@/ui';

/** The picture of a tile is a square this wide, and the column holding it and its words is as wide. */
export const PHOTO_TILE = 88;
/** The visible round remove button; its touch area is the 44 pt square it sits in. */
const REMOVE_VISIBLE = 26;
const REMOVE_TOUCH = 44;

export const ADD_PHOTO_LABEL = 'Add photo';
export const CAMERA_DENIED_MESSAGE = 'Allow CoraFlow to use the camera in Settings, then try again.';
export const LIBRARY_DENIED_MESSAGE = 'Allow CoraFlow to use your photos in Settings, then try again.';
export const REMOVE_TITLE = 'Remove this photo?';
export const REMOVE_MESSAGE = 'It will be taken off this record.';

/** Where a photo is: still being sent, failed (the person can send it again), or on the server. */
export type PhotoState = 'uploading' | 'failed' | 'done';

export interface StripPhoto {
  /** Any text that is the same for the life of the photo, even while it changes from a local file to a server copy. */
  id: string;
  /** A file:// URI of a picture just taken, or the https URL of one on the server. */
  uri: string;
  /** Default "done". */
  state?: PhotoState;
  /**
   * A line under the picture, for facts the module knows: "Alex E. · 12 Nov · expires in 5 days". It may take several lines. For
   * "uploading" and "failed" the strip writes its own words, and this line comes after them.
   */
  caption?: string;
  /** What a screen reader calls the picture. Default "Photo 2 of 5" ("Photo" when it is the only one). */
  label?: string;
  /** Headers the server wants for a picture behind a sign-in (`authHeaders()` of @/lib/api). Only used for a remote `uri`. */
  headers?: Record<string, string>;
}

export interface PhotoStripProps {
  photos: readonly StripPhoto[];
  /**
   * Called with the picture the person took or chose, already resized (longest edge 1600) and saved as JPEG in the cache. The
   * screen shows it as a photo in the "uploading" state and sends it; `discardPicked(uri)` removes the file afterwards.
   */
  onAdd?: (image: PickedImage) => void;
  /** Called after the person confirmed the removal of a photo. */
  onRemove?: (photo: StripPhoto) => void;
  /** Called when the person presses Retry under a photo that failed. */
  onRetry?: (photo: StripPhoto) => void;
  /** No Add tile once there are this many photos. */
  max?: number;
  /** A picture larger than this many bytes (after resizing) is refused before it is added, with `tooLargeMessage`. */
  maxBytes?: number;
  /** The sentence for a picture above `maxBytes`. Default: the size and the limit. */
  tooLargeMessage?: string;
  /** Which sources the Add tile offers. Default both: a camera and the photo library. */
  sources?: readonly ('camera' | 'library')[];
  /** Only look: no Add tile, no Remove, no Retry. */
  readOnly?: boolean;
  /** The Add tile's words. Default "Add photo". */
  addLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A row of photo thumbnails with an Add tile in front: take a photo or choose one (through `pickImage`, which shrinks it), see each
 * photo's own state, remove one after a confirmation, and send a failed one again. The strip keeps no photos itself: the screen
 * owns the list, adds a photo in the "uploading" state when `onAdd` fires, and changes its state as the upload goes.
 *
 *     <PhotoStrip photos={photos} onAdd={start} onRemove={remove} onRetry={start} max={6} maxBytes={5 * 1024 * 1024} />
 *
 * A state is always an icon and a word ("Uploading", "Upload failed"), under the picture and not over it, so it reads on any photo.
 * Pictures from the server are drawn by expo-image (its cache, and headers for the sign-in). The Add tile and the Remove button are
 * at least 44 pt to touch; a screen reader gets one stop per photo ("Photo 2 of 3, upload failed, opens full screen") and one for
 * Remove or Retry.
 *
 * A tap on a photo opens it full screen in the shared `PhotoViewer` (pinch and double-tap zoom, paging between the strip's photos),
 * in a read-only strip too, and for a photo that is still on this phone. The viewer follows the photo by its id: a photo that goes
 * from a local file to its server copy keeps being shown, and one that is taken off closes it. A photo's `caption` is written under
 * it in the viewer as well, and screen reader focus goes back to its tile when the viewer closes.
 */
export function PhotoStrip({
  photos,
  onAdd,
  onRemove,
  onRetry,
  max,
  maxBytes,
  tooLargeMessage,
  sources = ['camera', 'library'],
  readOnly = false,
  addLabel = ADD_PHOTO_LABEL,
  style,
  testID = 'photo-strip',
}: PhotoStripProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const addRef = useRef<View>(null);
  // The photo that is open full screen, by its id (a new list can put another photo at the same place; the id stays), and the tile
  // of each photo, for the screen reader focus that goes back to it when the viewer closes.
  const [openId, setOpenId] = useState<string | null>(null);
  const tiles = useRef(new Map<string, View>());
  const openIndex = openId === null ? -1 : photos.findIndex((photo) => photo.id === openId);
  // The open photo was taken off: the viewer closes for good.
  if (openId !== null && openIndex < 0) setOpenId(null);
  const viewerPhotos = useMemo<ViewerPhoto[]>(
    () => photos.map((photo, index) => ({ uri: photo.uri, headers: photo.headers, label: photo.label ?? photoName(index, photos.length), caption: photo.caption })),
    [photos],
  );
  const closeViewer = useCallback(() => {
    const node = openId === null ? null : (tiles.current.get(openId) ?? null);
    const handle = node === null ? null : findNodeHandle(node);
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
    setOpenId(null);
  }, [openId]);

  const canAdd = !readOnly && onAdd !== undefined && (max === undefined || photos.length < max) && sources.length > 0;

  const pick = useCallback(
    async (source: 'camera' | 'library') => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      setPicking(true);
      try {
        const result = await pickImage({ source, maxBytes, tooLargeMessage });
        if (isDenied(result)) {
          toast({ message: result.permission === 'camera' ? CAMERA_DENIED_MESSAGE : LIBRARY_DENIED_MESSAGE, tone: 'info' });
        } else if (isPicked(result)) {
          onAdd?.(result);
        }
      } catch (error) {
        const message = (error as { message?: unknown } | null)?.message;
        toast({ message: typeof message === 'string' && message !== '' ? message : "We couldn't add that photo. Try again.", tone: 'danger' });
      } finally {
        pickingRef.current = false;
        setPicking(false);
      }
    },
    [maxBytes, tooLargeMessage, onAdd],
  );

  const openAdd = () => {
    if (picking) return;
    void haptic('selection');
    if (sources.length === 1) void pick(sources[0]);
    else setChoosing(true);
  };

  const remove = useCallback(
    async (photo: StripPhoto) => {
      const yes = await confirm({ title: REMOVE_TITLE, message: REMOVE_MESSAGE, confirmLabel: 'Remove', destructive: true });
      if (yes) onRemove?.(photo);
    },
    [onRemove],
  );

  return (
    <View testID={testID} style={style}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingVertical: space.xs }}>
        {canAdd ? (
          <View style={{ width: PHOTO_TILE }}>
            <PressableScale
              ref={addRef}
              testID={`${testID}-add`}
              accessibilityRole="button"
              accessibilityLabel={addLabel}
              accessibilityState={{ disabled: picking, busy: picking }}
              disabled={picking}
              onPress={openAdd}
              style={[
                styles.add,
                { borderRadius: radius.tile, borderColor: color.lineStrong, backgroundColor: color.card },
              ]}
            >
              {picking ? <Spinner size={22} /> : <Icon name="plus" size={26} color={color.lagoon} strokeWidth="strong" />}
              <Text role="caption" tone="lagoon" style={styles.addLabel}>
                {addLabel}
              </Text>
            </PressableScale>
          </View>
        ) : null}

        {photos.map((photo, index) => {
          const state = photo.state ?? 'done';
          const name = photo.label ?? `Photo ${index + 1}`;
          // What a screen reader says of the tile: the photo's own name, its state, and that a press opens it full screen.
          const said = photo.label ?? photoName(index, photos.length);
          return (
            <View key={photo.id} testID={`${testID}-photo`} style={{ width: PHOTO_TILE }}>
              <View style={{ width: PHOTO_TILE, height: PHOTO_TILE }}>
                <PressableScale
                  ref={(node) => {
                    if (node) tiles.current.set(photo.id, node);
                    else tiles.current.delete(photo.id);
                  }}
                  testID={`${testID}-open`}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={openPhotoLabel(state === 'uploading' ? `${said}, uploading` : state === 'failed' ? `${said}, upload failed` : said)}
                  accessibilityState={state === 'uploading' ? { busy: true } : undefined}
                  scaleTo={1}
                  pressedOpacity={0.85}
                  onPress={() => setOpenId(photo.id)}
                  style={[
                    styles.frame,
                    {
                      borderRadius: radius.tile,
                      backgroundColor: color.fill,
                      borderColor: state === 'failed' ? color.danger : 'transparent',
                    },
                  ]}
                >
                  <Image
                    testID={`${testID}-image`}
                    source={photo.headers ? { uri: photo.uri, headers: photo.headers } : { uri: photo.uri }}
                    contentFit="cover"
                    transition={0}
                    accessible={false}
                    accessibilityIgnoresInvertColors
                    style={[StyleSheet.absoluteFill, { opacity: state === 'done' ? 1 : 0.5 }]}
                  />
                </PressableScale>
                {!readOnly && onRemove ? (
                  <PressableScale
                    testID={`${testID}-remove`}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
                    onPress={() => void remove(photo)}
                    scaleTo={0.9}
                    style={styles.removeTouch}
                  >
                    <View style={[styles.removeDot, { backgroundColor: color.card, borderColor: color.sep }]}>
                      <Icon name="x" size={14} color={color.lagoon} strokeWidth="strong" />
                    </View>
                  </PressableScale>
                ) : null}
              </View>

              {state === 'uploading' ? (
                <View style={styles.status}>
                  <Spinner size={14} thickness={2} />
                  <Text role="caption" tone="muted" style={styles.statusText} testID={`${testID}-status`}>
                    Uploading
                  </Text>
                </View>
              ) : null}
              {state === 'failed' ? (
                <>
                  <View style={styles.status}>
                    <Icon name="alert" size={14} color={color.danger} strokeWidth="strong" />
                    <Text role="caption" tone="danger" style={styles.statusText} testID={`${testID}-status`}>
                      Upload failed
                    </Text>
                  </View>
                  {!readOnly && onRetry ? (
                    <LinkButton
                      label="Retry"
                      icon="refresh"
                      size="sm"
                      accessibilityLabel={`Retry sending ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
                      onPress={() => onRetry(photo)}
                      style={styles.retry}
                      testID={`${testID}-retry`}
                    />
                  ) : null}
                </>
              ) : null}
              {photo.caption ? (
                <Text role="caption" tone="muted" style={styles.caption} testID={`${testID}-caption`}>
                  {photo.caption}
                </Text>
              ) : null}
            </View>
          );
        })}
      </ScrollView>

      <ActionSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        title={addLabel}
        opener={addRef}
        actions={[
          ...(sources.includes('camera') ? [{ label: 'Take a photo', onPress: () => void pick('camera') }] : []),
          ...(sources.includes('library') ? [{ label: 'Choose from library', onPress: () => void pick('library') }] : []),
        ]}
      />

      <PhotoViewer
        photos={viewerPhotos}
        index={openIndex >= 0 ? openIndex : null}
        onIndexChange={(next) => setOpenId(photos[next]?.id ?? null)}
        onClose={closeViewer}
        testID={`${testID}-viewer`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  add: {
    width: PHOTO_TILE,
    height: PHOTO_TILE,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  addLabel: {
    textAlign: 'center',
  },
  frame: {
    width: PHOTO_TILE,
    height: PHOTO_TILE,
    overflow: 'hidden',
    borderWidth: 2,
  },
  removeTouch: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: REMOVE_TOUCH,
    height: REMOVE_TOUCH,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    padding: 4,
  },
  removeDot: {
    width: REMOVE_VISIBLE,
    height: REMOVE_VISIBLE,
    borderRadius: REMOVE_VISIBLE / 2,
    borderWidth: StyleSheet.hairlineWidth * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  /** Wraps inside the 88 pt column instead of running into the next tile (Yoga does not shrink text by default). */
  statusText: {
    flexShrink: 1,
  },
  retry: {
    marginLeft: -12,
  },
  caption: {
    marginTop: 4,
  },
});
