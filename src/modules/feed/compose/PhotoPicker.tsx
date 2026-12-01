import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { isCanceled, isDenied, pickImage, type PickedImage } from '@/lib/files';
import { ActionSheet, Icon, PressableScale, Spinner, Text, haptic, toast, useTheme } from '@/ui';

/** The thumbnail is a square this wide; the remove button's touch area is 44 pt, its visible dot 26. */
export const PHOTO_TILE = 88;
const REMOVE_VISIBLE = 26;
const REMOVE_TOUCH = 44;

/** The server takes 10 MB a picture (wave A plan 3.2); `pickImage` shrinks first, so this is only a guard. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const TOO_LARGE_MESSAGE = 'That picture is too large. Choose a smaller one.';
export const CAMERA_DENIED_MESSAGE = 'Allow CoraFlow to use the camera in Settings, then try again.';
export const LIBRARY_DENIED_MESSAGE = 'Allow CoraFlow to use your photos in Settings, then try again.';

export interface PhotoPickerProps {
  photos: readonly PickedImage[];
  /** The picture the person took or chose, already resized (longest edge 1600) and saved as JPEG in the cache. */
  onAdd: (image: PickedImage) => void;
  /** The person removed a photo (no question: it is only a draft). */
  onRemove: (index: number) => void;
  /** No Add tile once there are this many. */
  max: number;
  /** The post is being sent: every photo shows "Uploading", and nothing can be added or removed. */
  uploading?: boolean;
  testID?: string;
}

/**
 * The photos of a new post (FEED-03): an "Add photos" tile in front, then a thumbnail for each picture with a remove button.
 * "Add photos" offers the camera and the library through `pickImage` (one picture a time: the library picker of the shared
 * file helpers takes one). A permission that was refused is explained, not an error. While the post is being sent each
 * thumbnail says "Uploading" with a spinner, under the picture so it reads on any photo.
 */
export function PhotoPicker({ photos, onAdd, onRemove, max, uploading = false, testID = 'feed-photos' }: PhotoPickerProps) {
  const { color, radius, space } = useTheme();
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const addRef = useRef<View>(null);

  const pick = useCallback(
    async (source: 'camera' | 'library') => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      setPicking(true);
      try {
        const result = await pickImage({ source, maxBytes: MAX_PHOTO_BYTES, tooLargeMessage: TOO_LARGE_MESSAGE });
        if (isDenied(result)) toast({ message: result.permission === 'camera' ? CAMERA_DENIED_MESSAGE : LIBRARY_DENIED_MESSAGE, tone: 'info' });
        else if (!isCanceled(result)) onAdd(result);
      } catch (error) {
        const message = (error as { message?: unknown } | null)?.message;
        toast({ message: typeof message === 'string' && message !== '' ? message : "We couldn't add that photo. Try again.", tone: 'danger' });
      } finally {
        pickingRef.current = false;
        setPicking(false);
      }
    },
    [onAdd],
  );

  const canAdd = !uploading && photos.length < max;

  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingVertical: space.xs, paddingRight: space.sm }}>
        {canAdd ? (
          <View style={{ width: PHOTO_TILE }}>
            <PressableScale
              ref={addRef}
              testID={`${testID}-add`}
              accessibilityRole="button"
              accessibilityLabel="Add photos"
              accessibilityHint="Take a photo or choose one from your library"
              accessibilityState={{ disabled: picking, busy: picking }}
              disabled={picking}
              onPress={() => {
                void haptic('selection');
                setChoosing(true);
              }}
              style={[styles.add, { borderRadius: radius.tile, borderColor: color.lineStrong, backgroundColor: color.card }]}
            >
              {picking ? <Spinner size={22} /> : <Icon name="camera" size={26} color={color.lagoon} strokeWidth="strong" />}
              <Text role="caption" tone="lagoon" style={styles.addLabel}>
                Add photos
              </Text>
            </PressableScale>
          </View>
        ) : null}

        {photos.map((photo, index) => (
          <View key={photo.uri} testID={`${testID}-photo`} style={{ width: PHOTO_TILE }}>
            <View style={{ width: PHOTO_TILE, height: PHOTO_TILE }}>
              <View
                accessible
                accessibilityRole="image"
                accessibilityLabel={uploading ? `Photo ${index + 1} of ${photos.length}, uploading` : `Photo ${index + 1} of ${photos.length}`}
                accessibilityState={uploading ? { busy: true } : undefined}
                style={[styles.frame, { borderRadius: radius.tile, backgroundColor: color.fill }]}
              >
                <Image
                  testID={`${testID}-image`}
                  source={{ uri: photo.uri }}
                  contentFit="cover"
                  transition={0}
                  accessibilityIgnoresInvertColors
                  style={[StyleSheet.absoluteFill, { opacity: uploading ? 0.5 : 1 }]}
                />
              </View>
              {uploading ? null : (
                <PressableScale
                  testID={`${testID}-remove`}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${index + 1}`}
                  onPress={() => {
                    void haptic('light');
                    onRemove(index);
                  }}
                  scaleTo={0.9}
                  style={styles.removeTouch}
                >
                  <View style={[styles.removeDot, { backgroundColor: color.card, borderColor: color.sep }]}>
                    <Icon name="x" size={14} color={color.lagoon} strokeWidth="strong" />
                  </View>
                </PressableScale>
              )}
            </View>
            {uploading ? (
              <View style={styles.status}>
                <Spinner size={14} thickness={2} />
                <Text role="caption" tone="muted" style={styles.statusText} testID={`${testID}-status`}>
                  Uploading
                </Text>
              </View>
            ) : null}
          </View>
        ))}
      </ScrollView>

      {photos.length > 0 ? (
        <Text role="caption" tone="muted" testID={`${testID}-count`}>
          {photos.length} of {max} photos
        </Text>
      ) : null}

      <ActionSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        title="Add photos"
        opener={addRef}
        actions={[
          { label: 'Take a photo', onPress: () => void pick('camera') },
          { label: 'Choose from library', onPress: () => void pick('library') },
        ]}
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
  addLabel: { textAlign: 'center' },
  frame: { width: PHOTO_TILE, height: PHOTO_TILE, overflow: 'hidden' },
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
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  statusText: { flexShrink: 1 },
});
