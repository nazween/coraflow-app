/**
 * Marking a photo with a red marker (task C-APP-AUD-02; acceptance 6): a sheet with the photo and, over it, a Skia canvas
 * that takes freehand lines. Undo takes back the last line, Clear takes them all, Save sends the picture with the lines
 * through the website's `save_annotated_photo`. Online only: offline the sheet is not opened (the screen says why).
 *
 * The lines of one opening live in the board, which is made anew for each photo: nothing has to be reset. The gesture is
 * built by the module's own function, as the kit's SignaturePad does its drawing, so no ref is read while rendering. The
 * lines are kept in a holder of the board (`Lines`), not in the function's closure: React may call the initializer of a state
 * twice (Strict Mode), and every gesture it made must draw on the same lines.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Canvas, Path } from '@shopify/react-native-skia';
import { Gesture, GestureDetector, type PanGesture } from 'react-native-gesture-handler';

import { PortalImage } from '@/lib/api';
import { requireOnline } from '@/lib/net';
import { Button, LinkButton, Sheet, Spinner, Text, toast, useTheme, type SheetProps } from '@/ui';

import { saveAnnotatedPhoto } from '../api';
import { finalSentence, noteWriteRefusal } from '../refusal';
import { MARKER_COLOR, MARKER_WIDTH, PHOTO_LOAD_FAILED_MESSAGE, markerPath, renderAnnotated, type MarkerStroke } from '../annotation';
import type { RunnerPhoto } from '../useRunner';

export const ANNOTATE_OFFLINE_MESSAGE = 'You need a connection to mark up a photo. Your answers are kept on this phone.';
export const ANNOTATE_EMPTY_MESSAGE = 'Draw on the photo with one finger first.';
export const ANNOTATED_MESSAGE = 'Photo marked up and saved.';
export const ANNOTATE_FAILED_MESSAGE = "We couldn't save the marked photo. Try again.";
export const ANNOTATE_TITLE = 'Mark the photo';
export const ANNOTATE_SUBTITLE = 'Circle what needs fixing with one finger.';

/** A mark-up only makes sense for a photo the server holds (it needs the photo's id). */
export function canAnnotate(photo: RunnerPhoto | null): photo is RunnerPhoto & { photoId: number } {
  return photo !== null && photo.photoId !== null && photo.state === 'done';
}

const MIN_STEP = 2;

/** The lines that ended, and the one being drawn: read and changed only in the gesture's callbacks, the tools and Save. */
interface Lines {
  strokes: MarkerStroke[];
  live: MarkerStroke | null;
}

interface BoardInput {
  setStrokes: (strokes: MarkerStroke[]) => void;
  setLive: (live: MarkerStroke | null) => void;
  lines: Lines;
  testID: string;
}

/** The gesture that draws on one photo, and the tools. */
interface Board {
  pan: PanGesture;
  /** Takes back the last line. */
  undo: () => void;
  /** Takes them all away. */
  clear: () => void;
}

/**
 * The gesture and the tools of one opening (made once per photo, so the lines always start over). One finger on the photo:
 * a line starts where it goes down, grows as it moves and ends as a stroke when it lifts.
 */
function makeBoard(input: BoardInput): Board {
  const { setStrokes, setLive, lines, testID } = input;
  const pan = Gesture.Pan()
    .withTestId(`${testID}-pan`)
    .maxPointers(1)
    .minDistance(0)
    .shouldCancelWhenOutside(false)
    .runOnJS(true)
    .onBegin((event) => {
      lines.live = [{ x: event.x, y: event.y }];
      setLive(lines.live.slice());
    })
    .onUpdate((event) => {
      const points = lines.live;
      if (!points) return;
      const last = points[points.length - 1];
      if (last && Math.abs(event.x - last.x) < MIN_STEP && Math.abs(event.y - last.y) < MIN_STEP) return;
      points.push({ x: event.x, y: event.y });
      setLive(points.slice());
    })
    .onFinalize(() => {
      const points = lines.live;
      lines.live = null;
      setLive(null);
      if (!points || points.length === 0) return;
      lines.strokes = [...lines.strokes, points];
      setStrokes(lines.strokes);
    });
  return {
    pan,
    undo: () => {
      lines.strokes = lines.strokes.slice(0, -1);
      setStrokes(lines.strokes);
    },
    clear: () => {
      lines.strokes = [];
      lines.live = null;
      setStrokes([]);
      setLive(null);
    },
  };
}

/** The picture with the lines, as base64 JPEG (no `data:` prefix). `renderAnnotated` unless a test brings its own. */
export type AnnotatedRenderer = typeof renderAnnotated;

export interface PhotoAnnotatorProps {
  visible: boolean;
  photo: RunnerPhoto | null;
  onClose: () => void;
  render?: AnnotatedRenderer;
  /** The address the server gives the marked photo. */
  onSaved?: (photoId: number, newUrl: string | null) => void;
  /** The server refused the inspection itself (locked, or gone): the runner shows its banner, or closes. */
  onRefused?: () => void;
  /** The inspection the photo belongs to: what a refusal of the inspection itself is kept under. */
  inspectionId: number;
  /** The button that opened the sheet, so a screen reader's focus goes back to it. */
  opener?: SheetProps['opener'];
  testID?: string;
}

export function PhotoAnnotator({ visible, photo, onClose, render = renderAnnotated, onSaved, onRefused, inspectionId, opener, testID = 'audit-annotator' }: PhotoAnnotatorProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={ANNOTATE_TITLE} subtitle={ANNOTATE_SUBTITLE} opener={opener}>
      {visible && photo ? <MarkerBoard key={photo.id} photo={photo} onClose={onClose} render={render} onSaved={onSaved} onRefused={onRefused} inspectionId={inspectionId} testID={testID} /> : null}
    </Sheet>
  );
}

interface BoardProps {
  photo: RunnerPhoto;
  onClose: () => void;
  render: AnnotatedRenderer;
  onSaved?: (photoId: number, newUrl: string | null) => void;
  onRefused?: () => void;
  inspectionId: number;
  testID: string;
}

/** The photo, the lines and the tools. Made for each photo the sheet opens on, so the lines always start over. */
function MarkerBoard({ photo, onClose, render, onSaved, onRefused, inspectionId, testID }: BoardProps) {
  const theme = useTheme();
  const { color, radius, space } = theme;
  const [strokes, setStrokes] = useState<MarkerStroke[]>([]);
  const [live, setLive] = useState<MarkerStroke | null>(null);
  const [view, setView] = useState<{ width: number; height: number } | null>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [lines] = useState<Lines>(() => ({ strokes: [], live: null }));
  const [board] = useState(() => makeBoard({ setStrokes, setLive, lines, testID }));

  const undo = (): void => board.undo();
  const clear = (): void => board.clear();

  const save = async (): Promise<void> => {
    if (saving) return;
    const drawn = lines.strokes;
    if (drawn.length === 0) {
      toast({ message: ANNOTATE_EMPTY_MESSAGE, tone: 'info' });
      return;
    }
    if (!view || !imageSize) {
      toast({ message: PHOTO_LOAD_FAILED_MESSAGE, tone: 'danger' });
      return;
    }
    setSaving(true);
    try {
      const base64 = await render(photo.uri, [...drawn], view, imageSize);
      const newUrl = await saveAnnotatedPhoto(photo.photoId as number, base64);
      onSaved?.(photo.photoId as number, newUrl);
      toast({ message: ANNOTATED_MESSAGE, tone: 'success' });
      onClose();
    } catch (error) {
      // The sheet goes, so the runner's banner (locked) or its closing (gone) is seen.
      if (noteWriteRefusal('save_annotated_photo', inspectionId, error)) {
        onRefused?.();
        onClose();
        return;
      }
      // A refusal that a retry cannot change (a 409, a 404) is shown with the server's sentence, never as "Try again".
      toast({ message: finalSentence(error) ?? ANNOTATE_FAILED_MESSAGE, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const marks = strokes.length;
  return (
    <View style={{ gap: space.md }}>
      <View
        accessible
        accessibilityLabel={`Photo to mark up, ${String(marks)} ${marks === 1 ? 'mark' : 'marks'}`}
        accessibilityHint="Draw on the photo with one finger. Use Undo to take back the last line."
        onLayout={(event) => setView({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        style={[styles.frame, { backgroundColor: color.fill, borderRadius: radius.tile }]}
        testID={`${testID}-frame`}
      >
        <PortalImage
          uri={photo.uri}
          contentFit="contain"
          transition={0}
          onLoad={(event) => setImageSize({ width: event.source.width, height: event.source.height })}
          style={StyleSheet.absoluteFill}
          testID={`${testID}-photo`}
        />
        <GestureDetector gesture={board.pan}>
          <View collapsable={false} style={StyleSheet.absoluteFill} testID={`${testID}-surface`}>
            <Canvas style={StyleSheet.absoluteFill}>
              {strokes.map((points, index) => (
                <StrokeLine key={index} points={points} />
              ))}
              {live ? <StrokeLine key="live" points={live} /> : null}
            </Canvas>
          </View>
        </GestureDetector>
      </View>

      <View style={styles.tools}>
        <LinkButton label="Undo" icon="undo" size="sm" disabled={marks === 0 || saving} onPress={undo} testID={`${testID}-undo`} />
        <LinkButton label="Clear" icon="x" size="sm" accessibilityLabel="Clear the marks" disabled={marks === 0 || saving} onPress={clear} testID={`${testID}-clear`} />
      </View>

      <Button
        label="Save"
        icon="check"
        loading={saving}
        loadingLabel="Saving..."
        disabled={saving || !canAnnotate(photo)}
        block
        onPress={() => {
          // Asked again at the moment of the press: the sheet is not opened offline, but the phone may have gone since.
          requireOnline(() => void save(), { toast, message: ANNOTATE_OFFLINE_MESSAGE });
        }}
        testID={`${testID}-save`}
      />
      {imageSize === null ? (
        <View style={styles.loading}>
          <Spinner size={14} />
          <Text role="caption" tone="muted">
            Loading the photo
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function StrokeLine({ points }: { points: MarkerStroke }) {
  return <Path path={markerPath(points)} style="stroke" strokeWidth={MARKER_WIDTH} strokeCap="round" strokeJoin="round" color={MARKER_COLOR} />;
}

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 10, overflow: 'hidden' },
  tools: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
});
