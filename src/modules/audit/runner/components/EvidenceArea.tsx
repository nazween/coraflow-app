/**
 * The photo and note area of a question (task C-APP-AUD-02; acceptance 2, 3, 5 and 6; mockup phone 7). It opens by itself for
 * an answer the template marks as needing evidence, and holds:
 *
 *  - an Add tile: the camera or the library through `pickImage` (the picture is shrunk to 1600 pixels on its long edge), then
 *    the photo at once from its local file with a mark that says it is on its way;
 *  - the photos of the question: each opens full screen in the shared photo viewer (pinch and double-tap zoom, paging between the
 *    photos of the question), the one still on this phone as well as the one the server holds. The viewer has a "Mark up" button
 *    for a photo the server holds (the red marker, which the tap used to open directly). A server photo can be deleted (online
 *    only); one still on this phone can be taken back;
 *  - a note, saved quietly as the person types.
 *
 * When Next stops here for want of a photo or a note, the Add tile gets a danger outline (REVIEW.md C3).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, View, findNodeHandle } from 'react-native';

import { CAMERA_DENIED_MESSAGE, LIBRARY_DENIED_MESSAGE } from '@/features/opskit';
import { PortalImage } from '@/lib/api';
import { isDenied, isPicked, pickImage, type PickedImage } from '@/lib/files';
import { requireOnline } from '@/lib/net';
import {
  ActionSheet,
  Icon,
  LinkButton,
  PhotoViewer,
  PressableScale,
  Spinner,
  Text,
  TextArea,
  confirm,
  haptic,
  openPhotoLabel,
  photoName,
  toast,
  useTheme,
  type SheetProps,
  type ViewerPhoto,
} from '@/ui';

import { DELETE_PHOTO_OFFLINE_MESSAGE, type RunnerPhoto } from '../useRunner';

export const EVIDENCE_LABEL = 'Show what needs fixing';
export const ADD_PHOTO_LABEL = 'Add photo';
export const NOTE_LABEL = 'Note for the attendant';
export const NOTE_PLACEHOLDER = 'Note for the attendant, e.g. limescale around the tap.';
export const DELETE_PHOTO_TITLE = 'Delete this photo?';
export const DELETE_PHOTO_MESSAGE = 'It is taken off this question.';
export const PHOTO_FAILED_MESSAGE = "We couldn't add that photo. Try again.";
export const UPLOADING_WORD = 'Uploading';
export const WAITING_WORD = 'Waiting for a connection';
export const FAILED_WORD = 'Upload failed';
/** A 422 is final for that file. The outbox keeps no human sentence, only the status, so this one is said here. */
export const PHOTO_REFUSED_MESSAGE = 'The server refused this photo. Remove it and take another.';

/** The picture of a tile: wide like the mockup's photo tile, a little taller for the Add tile's words. */
export const PHOTO_TILE_WIDTH = 160;
export const PHOTO_TILE_HEIGHT = 106;
const REMOVE_VISIBLE = 28;
const REMOVE_TOUCH = 44;

export interface EvidenceAreaProps {
  photos: readonly RunnerPhoto[];
  notes: string;
  onNote: (notes: string) => void;
  /** A photo was taken or chosen. The screen shows it at once and queues its upload. */
  onAdd: (image: PickedImage) => void;
  /** Deletes a photo the server holds (online only, after a confirmation). */
  onDelete: (photo: RunnerPhoto) => void;
  /** Takes back a photo of this phone: its upload is cancelled and its file removed. */
  onRemove: (photo: RunnerPhoto) => void;
  /** Sends a photo of this phone again after it was refused. */
  onRetry: (photo: RunnerPhoto) => void;
  /** Opens the red marker over a photo the server holds: the "Mark up" button of the full-screen viewer, which closes first. */
  onAnnotate: (photo: RunnerPhoto, opener: SheetProps['opener']) => void;
  readOnly: boolean;
  /** Next stopped here for want of a photo or a note: the Add tile gets the danger outline. */
  need: boolean;
  /** The camera came back with a picture: the screen flashes white (300 ms) and plays the medium haptic. */
  onCaptured: () => void;
  /** The many of this question already on their way: no Add tile from here on. */
  max?: number;
  /** Whether the note is part of the area. Off for the photos of one item of a list question, which have no note. Default true. */
  showNote?: boolean;
  testID?: string;
}

export function EvidenceArea({
  photos,
  notes,
  onNote,
  onAdd,
  onDelete,
  onRemove,
  onRetry,
  onAnnotate,
  readOnly,
  need,
  onCaptured,
  max,
  showNote = true,
  testID = 'audit-evidence',
}: EvidenceAreaProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);
  const addRef = useRef<View>(null);
  // The photo that is open full screen, by its id (the id of a photo stays when its upload ends; its place in the list can change),
  // and the tile of each photo: the marker's opener, and where screen reader focus goes when the viewer closes.
  const [openId, setOpenId] = useState<string | null>(null);
  const tiles = useRef(new Map<string, View>());
  const openIndex = openId === null ? -1 : photos.findIndex((photo) => photo.id === openId);
  // The open photo was taken back or deleted: the viewer closes for good.
  if (openId !== null && openIndex < 0) setOpenId(null);
  const viewerPhotos = useMemo<ViewerPhoto[]>(
    () => photos.map((photo, index) => ({ uri: photo.uri, label: photoName(index, photos.length), markable: photo.photoId !== null })),
    [photos],
  );

  const closeViewer = useCallback(() => {
    const node = openId === null ? null : (tiles.current.get(openId) ?? null);
    const handle = node === null ? null : findNodeHandle(node);
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
    setOpenId(null);
  }, [openId]);

  // "Mark up": the viewer closes first, since the marker is a sheet of the app and a toast ("You need a connection") would be hidden
  // behind the viewer; the marker's own focus return then goes to the tile.
  const markUp = useCallback(
    (index: number) => {
      const photo = photos[index];
      if (!photo) return;
      const opener: SheetProps['opener'] = { current: tiles.current.get(photo.id) ?? null };
      setOpenId(null);
      onAnnotate(photo, opener);
    },
    [photos, onAnnotate],
  );

  const canAdd = !readOnly && (max === undefined || photos.length < max);

  const pick = useCallback(
    async (source: 'camera' | 'library'): Promise<void> => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      setPicking(true);
      try {
        const result = await pickImage({ source });
        if (isDenied(result)) {
          toast({ message: result.permission === 'camera' ? CAMERA_DENIED_MESSAGE : LIBRARY_DENIED_MESSAGE, tone: 'info' });
        } else if (isPicked(result)) {
          if (source === 'camera') onCaptured();
          onAdd(result);
        }
      } catch (error) {
        const message = (error as { message?: unknown } | null)?.message;
        toast({ message: typeof message === 'string' && message !== '' ? message : PHOTO_FAILED_MESSAGE, tone: 'danger' });
      } finally {
        pickingRef.current = false;
        setPicking(false);
      }
    },
    [onAdd, onCaptured],
  );

  const remove = useCallback(
    async (photo: RunnerPhoto): Promise<void> => {
      const ask = async (): Promise<void> => {
        const yes = await confirm({ title: DELETE_PHOTO_TITLE, message: DELETE_PHOTO_MESSAGE, confirmLabel: 'Delete', destructive: true });
        if (!yes) return;
        if (photo.photoId !== null) onDelete(photo);
        else onRemove(photo);
      };
      if (photo.photoId !== null) {
        // A photo the server holds is deleted online only. The connection is asked before the question, so the message
        // is shown while nothing covers it, and nobody is asked to confirm what cannot happen.
        requireOnline(() => void ask(), { toast, message: DELETE_PHOTO_OFFLINE_MESSAGE });
        return;
      }
      await ask();
    },
    [onDelete, onRemove],
  );

  return (
    <View style={{ gap: space.sm }} testID={testID}>
      <Text role="subhead" tone="lagoon">
        {EVIDENCE_LABEL}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.md, paddingVertical: space.xs }} testID={`${testID}-photos`}>
        {canAdd ? (
          <View style={{ width: 112 }}>
            <PressableScale
              ref={addRef}
              testID={`${testID}-add`}
              accessibilityRole="button"
              accessibilityLabel={ADD_PHOTO_LABEL}
              accessibilityState={{ disabled: picking, busy: picking }}
              disabled={picking}
              onPress={() => {
                if (picking) return;
                void haptic('selection');
                setChoosing(true);
              }}
              style={[
                styles.add,
                need ? { borderStyle: 'solid', borderColor: color.danger } : { borderStyle: 'dashed', borderColor: color.skyInk },
                { borderRadius: radius.tile + 3, backgroundColor: color.card },
              ]}
            >
              {picking ? <Spinner size={22} /> : <Icon name="camera" size={28} color={need ? color.danger : color.skyInk} />}
              <Text role="subhead" tone={need ? 'danger' : 'skyInk'} style={styles.center}>
                {ADD_PHOTO_LABEL}
              </Text>
            </PressableScale>
          </View>
        ) : null}
        {photos.map((photo, index) => (
          <PhotoTile
            key={photo.id}
            photo={photo}
            name={`Photo ${String(index + 1)}`}
            said={photoName(index, photos.length)}
            readOnly={readOnly}
            onRemove={() => void remove(photo)}
            onRetry={() => onRetry(photo)}
            onOpen={() => setOpenId(photo.id)}
            tileRef={(node) => {
              if (node) tiles.current.set(photo.id, node);
              else tiles.current.delete(photo.id);
            }}
            testID={`${testID}-photo`}
          />
        ))}
      </ScrollView>
      {showNote ? (
        <TextArea
          value={notes}
          onChange={onNote}
          placeholder={NOTE_PLACEHOLDER}
          accessibilityLabel={NOTE_LABEL}
          disabled={readOnly}
          minHeight={64}
          maxHeight={160}
          testID={`${testID}-note`}
        />
      ) : null}
      <ActionSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        title={ADD_PHOTO_LABEL}
        opener={addRef}
        actions={[
          { label: 'Take a photo', onPress: () => void pick('camera') },
          { label: 'Choose from library', onPress: () => void pick('library') },
        ]}
      />
      <PhotoViewer
        photos={viewerPhotos}
        index={openIndex >= 0 ? openIndex : null}
        onIndexChange={(next) => setOpenId(photos[next]?.id ?? null)}
        onClose={closeViewer}
        onAnnotate={markUp}
        testID={`${testID}-viewer`}
      />
    </View>
  );
}

interface PhotoTileProps {
  photo: RunnerPhoto;
  /** What Remove and Retry call it: "Photo 2". */
  name: string;
  /** What a screen reader calls the tile: "Photo 2 of 5". */
  said: string;
  readOnly: boolean;
  onRemove: () => void;
  onRetry: () => void;
  /** The tile was pressed: open the photo full screen. */
  onOpen: () => void;
  /** Hands the tile's view to the area (for the focus that goes back to it, and the marker's opener). */
  tileRef: (node: View | null) => void;
  testID: string;
}

function stateWords(photo: RunnerPhoto): string | null {
  if (photo.state === 'uploading') return UPLOADING_WORD;
  if (photo.state === 'waiting') return WAITING_WORD;
  if (photo.state === 'failed') return photo.finalRefusal ? PHOTO_REFUSED_MESSAGE : FAILED_WORD;
  return null;
}

function PhotoTile({ photo, name, said, readOnly, onRemove, onRetry, onOpen, tileRef, testID }: PhotoTileProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;
  const state = stateWords(photo);
  const lower = name.charAt(0).toLowerCase() + name.slice(1);

  const picture = (
    <PortalImage
      testID={`${testID}-image`}
      uri={photo.uri}
      contentFit="cover"
      transition={0}
      accessible={false}
      accessibilityIgnoresInvertColors
      style={[StyleSheet.absoluteFill, { opacity: photo.state === 'done' ? 1 : 0.5 }]}
    />
  );

  const frameStyle = [styles.frame, { borderRadius: radius.tile + 3, backgroundColor: color.fill, borderColor: photo.state === 'failed' ? color.danger : 'transparent' }];

  return (
    <View testID={testID} style={{ width: PHOTO_TILE_WIDTH }}>
      {/* Not accessible itself, as the kit's PhotoStrip: the picture and Remove are two stops of their own. Inside an accessible
          view iOS merges them, and "Remove photo" could not be activated. */}
      <View style={styles.tile}>
        {/* Every photo opens full screen, the one on this phone as well as the one the server holds. */}
        <PressableScale
          ref={tileRef}
          testID={`${testID}-open`}
          accessibilityRole="imagebutton"
          accessibilityLabel={openPhotoLabel(state ? `${said}, ${state}` : said)}
          accessibilityState={photo.state === 'uploading' ? { busy: true } : undefined}
          scaleTo={1}
          pressedOpacity={0.85}
          onPress={onOpen}
          style={frameStyle}
        >
          {picture}
        </PressableScale>
        {!readOnly ? (
          <PressableScale
            testID={`${testID}-remove`}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${lower}`}
            onPress={onRemove}
            scaleTo={0.9}
            style={styles.removeTouch}
          >
            <View style={[styles.removeDot, { backgroundColor: color.card, borderColor: color.sep }]}>
              <Icon name="x" size={14} color={color.lagoon} strokeWidth="strong" />
            </View>
          </PressableScale>
        ) : null}
      </View>
      {state ? (
        <View style={styles.status}>
          {photo.state === 'uploading' ? <Spinner size={14} thickness={2} /> : <Icon name={photo.state === 'failed' ? 'alert' : 'cloud-off'} size={14} color={photo.state === 'failed' ? color.danger : color.muted} strokeWidth="strong" />}
          <Text role="caption" tone={photo.state === 'failed' ? 'danger' : 'muted'} style={styles.statusText} testID={`${testID}-status`}>
            {state}
          </Text>
        </View>
      ) : null}
      {photo.state === 'failed' && !photo.finalRefusal && !readOnly ? (
        <LinkButton label="Retry" icon="refresh" size="sm" accessibilityLabel={`Retry sending ${lower}`} onPress={onRetry} style={styles.retry} testID={`${testID}-retry`} />
      ) : null}
      <View style={{ height: space.xs }} />
    </View>
  );
}

const styles = StyleSheet.create({
  add: { height: PHOTO_TILE_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1.75 },
  center: { textAlign: 'center' },
  /** The tile's own size: the picture and, over its corner, the Remove button, as two stops of a screen reader. */
  tile: { width: PHOTO_TILE_WIDTH, height: PHOTO_TILE_HEIGHT },
  frame: { width: PHOTO_TILE_WIDTH, height: PHOTO_TILE_HEIGHT, overflow: 'hidden', borderWidth: 2 },
  removeTouch: { position: 'absolute', top: 0, right: 0, width: REMOVE_TOUCH, height: REMOVE_TOUCH, alignItems: 'flex-end', justifyContent: 'flex-start', padding: 4 },
  removeDot: { width: REMOVE_VISIBLE, height: REMOVE_VISIBLE, borderRadius: REMOVE_VISIBLE / 2, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  statusText: { flexShrink: 1 },
  retry: { marginLeft: -12 },
});
