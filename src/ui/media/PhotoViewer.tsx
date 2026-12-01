import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Modal,
  StatusBar,
  StyleSheet,
  View,
  findNodeHandle,
  useWindowDimensions,
  type AccessibilityActionEvent,
  type ModalProps,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/ui/Icon';
import { PressableScale, Spinner, Text } from '@/ui/primitives';
import { duration, easing, useTheme } from '@/ui/theme';

import { CLOSE_PHOTO_LABEL, photoName } from './labels';
import { useViewerGestures } from './useViewerGestures';
import { ViewerPage, pageKey, type PageStatus, type ViewerPhoto } from './ViewerPage';
import { dragOpacity, dragScale, fitSize, type Size } from './zoomMath';

export type { ViewerPhoto } from './ViewerPage';

/**
 * The viewer is black in both colour schemes on purpose: a photo is judged against black, as in the system's own photo viewer.
 * The buttons and words on it have their own dark scrim and white ink, so they read over any photo.
 */
const BLACK = '#000000';
const INK = '#FFFFFF';
const SCRIM = 'rgba(0, 0, 0, 0.62)';
const RIM = 'rgba(255, 255, 255, 0.32)';

/** The viewer stays on screen this long after it was asked to close, for its fade out; then it is taken away. */
export const VIEWER_EXIT_MS = duration.fade + 40;

/** The plain fade of the backdrop and the photo, in and out. ReduceMotion.Never: it is the one thing that stays under Reduce Motion. */
const fade = { duration: duration.fade, easing: easing.ease, reduceMotion: ReduceMotion.Never };

const ORIENTATIONS: ModalProps['supportedOrientations'] = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'];

export const PHOTO_LOAD_ERROR_TITLE = "We couldn't load this photo.";
export const PHOTO_RETRY_LABEL = 'Try again';
export const MARK_UP_LABEL = 'Mark up';

export interface PhotoViewerProps {
  /** The photos, in order. */
  photos: readonly ViewerPhoto[];
  /** The photo that is open (from 0), or null / undefined while the viewer is closed. A number past the end is taken as the last photo. */
  index: number | null | undefined;
  /** Close was asked for: the Close button, a swipe down, the Android back button, a screen reader's escape gesture. */
  onClose: () => void;
  /** The person moved to another photo (by a swipe, or a screen reader's adjust). Give the new `index` back. */
  onIndexChange?: (index: number) => void;
  /**
   * Gives the viewer a "Mark up" button (over the photos that are `markable`). It is called with the index of the photo shown; the
   * viewer stays open, so the caller closes it when what it opens needs the screen.
   */
  onAnnotate?: (index: number) => void;
  /** What the Close button is called. Default "Close photo". */
  closeLabel?: string;
  /** The viewer's test id; its parts add `-close`, `-count`, `-caption`, `-annotate`, `-page-N`, `-image-N`, `-loading`, `-error`, `-retry`, `-modal`. */
  testID?: string;
}

interface Kept {
  photos: readonly ViewerPhoto[];
  index: number;
}

/**
 * Every photo full screen, wherever the app shows one (task Y-APP-01): a black backdrop and the photo fitted to the screen.
 *
 *  - pinch to zoom from 1x to 5x about the fingers, and drag the zoomed photo (held inside its edges);
 *  - double tap to zoom to 2.5x at the tap, and again to go back;
 *  - swipe down to close while fitted (the backdrop fades as the photo is dragged away);
 *  - swipe sideways to another photo while fitted, with "2 of 5" under the photo;
 *  - the Close button (44 pt) is first in the focus order and takes screen reader focus when the viewer opens; the viewer says
 *    that it opened; a screen reader pages with its adjust action and zooms with its "Zoom in" and "Zoom out" actions.
 *
 * It is a modal over the whole app, hides the status bar while open and keeps its buttons inside the safe areas. The gestures run
 * on the UI thread. Under Reduce Motion nothing travels or springs: the backdrop and the photo fade in and out, and zoom and paging
 * happen at once. A photo loads through `PortalImage` (the same bearer the thumbnails use), with a spinner meanwhile and a
 * "Try again" card when it cannot load.
 *
 * It keeps no list: the caller owns `photos` and `index` and gives the new index back from `onIndexChange`.
 *
 *     <PhotoViewer photos={photos} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} />
 */
export function PhotoViewer({ photos, index, onClose, onIndexChange, onAnnotate, closeLabel = CLOSE_PHOTO_LABEL, testID = 'photo-viewer' }: PhotoViewerProps) {
  // A number that is not finite (NaN) is taken as closed: it would never equal the kept index, and the viewer would render again and again.
  const requested = typeof index === 'number' && Number.isFinite(index) && photos.length > 0 ? Math.max(0, Math.min(photos.length - 1, Math.trunc(index))) : null;
  const open = requested !== null;

  // What the viewer shows is kept while it fades out, since the caller has already cleared its `index` by then.
  const [kept, setKept] = useState<Kept | null>(null);
  const [mounted, setMounted] = useState(false);
  if (requested !== null && (kept === null || kept.photos !== photos || kept.index !== requested)) setKept({ photos, index: requested });
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open || !mounted) return undefined;
    const timer = setTimeout(() => {
      setMounted(false);
      setKept(null);
    }, VIEWER_EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, mounted]);

  if (!mounted || kept === null) return null;

  return (
    <Modal
      testID={`${testID}-modal`}
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={ORIENTATIONS}
      onRequestClose={onClose}
    >
      {/* A Modal is a window of its own on Android, outside the app's root view: its gestures need a root of their own. */}
      <GestureHandlerRootView style={styles.fill}>
        <ViewerBody
          photos={kept.photos}
          index={kept.index}
          open={open}
          onClose={onClose}
          onIndexChange={onIndexChange}
          onAnnotate={onAnnotate}
          closeLabel={closeLabel}
          testID={testID}
        />
      </GestureHandlerRootView>
    </Modal>
  );
}

interface BodyProps {
  photos: readonly ViewerPhoto[];
  index: number;
  open: boolean;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
  onAnnotate?: (index: number) => void;
  closeLabel: string;
  testID: string;
}

function ViewerBody({ photos, index, open, onClose, onIndexChange, onAnnotate, closeLabel, testID }: BodyProps) {
  const { reduceMotion, space } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const count = photos.length;

  // The page that is shown. It follows the caller's `index`: a swipe moves it and tells the caller, and when the caller moves it by
  // itself (a new list put another photo at that place) the pager jumps there with no slide.
  const [page, setPage] = useState(index);
  const [seen, setSeen] = useState(index);
  const [jump, setJump] = useState(0);
  if (index !== seen) {
    setSeen(index);
    if (index !== page) {
      setPage(index);
      setJump((n) => n + 1);
    }
  }
  const shown = Math.max(0, Math.min(page, count - 1));
  const photo = photos[shown];

  // The latest callbacks, for the gesture, which is built once per screen size.
  const latest = useRef({ onClose, onIndexChange });
  useEffect(() => {
    latest.current = { onClose, onIndexChange };
  });
  const turned = useCallback((next: number) => {
    setPage(next);
    latest.current.onIndexChange?.(next);
  }, []);
  const dismissed = useCallback(() => latest.current.onClose(), []);

  const motion = useViewerGestures({ testID, width, height, count, startPage: shown, reduceMotion, onPage: turned, onDismiss: dismissed });
  const { scale, x, y, pagerX, dragY } = motion;
  const { jumpTo, setFitted, setLocked } = motion;

  // The pager is put on the page at once when the caller moved it, and again when the screen turned (a page is as wide as the screen).
  const shownRef = useRef(shown);
  useEffect(() => {
    shownRef.current = shown;
  });
  useEffect(() => {
    jumpTo(shownRef.current);
  }, [jump, width, height, jumpTo]);

  // What each page has told us: how its picture is doing, how big the photo is, and how many times it was tried again.
  const [status, setStatus] = useState<Record<string, PageStatus>>({});
  const [naturals, setNaturals] = useState<Record<string, Size>>({});
  const [attempts, setAttempts] = useState<Record<string, number>>({});
  const onStatus = useCallback((key: string, next: PageStatus) => setStatus((now) => (now[key] === next ? now : { ...now, [key]: next })), []);
  const onNatural = useCallback(
    (key: string, size: Size) => setNaturals((now) => (now[key]?.width === size.width && now[key]?.height === size.height ? now : { ...now, [key]: size })),
    [],
  );

  const currentKey = pageKey(photo, shown);
  const natural = naturals[currentKey];
  const currentStatus: PageStatus = status[currentKey] ?? 'loading';

  // The gestures keep the zoomed photo inside its edges: they need the size the photo has when it is fitted.
  useEffect(() => {
    setFitted(fitSize(natural, { width, height }));
  }, [natural, width, height, setFitted]);

  const retry = useCallback(() => {
    setStatus((now) => ({ ...now, [currentKey]: 'loading' }));
    setAttempts((now) => ({ ...now, [currentKey]: (now[currentKey] ?? 0) + 1 }));
  }, [currentKey]);

  // The backdrop, the photo and the buttons fade in when it opens and out when it closes. The same fade is all that moves under Reduce Motion.
  const presence = useSharedValue(0);
  useEffect(() => {
    presence.set(withTiming(open ? 1 : 0, fade));
    setLocked(!open);
  }, [open, presence, setLocked]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: presence.get() * dragOpacity(dragY.get(), height) }));
  const chromeStyle = useAnimatedStyle(() => ({ opacity: presence.get() * dragOpacity(dragY.get(), height) }));
  const stageStyle = useAnimatedStyle(() => ({
    opacity: presence.get(),
    transform: [{ translateY: dragY.get() }, { scale: dragScale(dragY.get(), height) }],
  }));
  const pagerStyle = useAnimatedStyle(() => ({ transform: [{ translateX: pagerX.get() }] }));

  // Screen reader focus goes to Close when the viewer opens, and the viewer says that it opened.
  const closeRef = useRef<View>(null);
  useEffect(() => {
    const handle = findNodeHandle(closeRef.current);
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle);
    AccessibilityInfo.announceForAccessibility(count > 1 ? `Photo viewer. ${photoName(shown, count)}` : 'Photo viewer');
    // Once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (delta: number) => {
    const next = shown + delta;
    if (next < 0 || next >= count) return;
    motion.slideTo(next);
    turned(next);
  };
  const onAction = (event: AccessibilityActionEvent) => {
    const name = event.nativeEvent.actionName;
    if (name === 'increment') step(1);
    else if (name === 'decrement') step(-1);
    else if (name === 'zoomIn') motion.zoomIn();
    else if (name === 'zoomOut') motion.zoomOut();
  };

  const name = photo?.label ?? photoName(shown, count);
  const spoken = currentStatus === 'error' ? `${name}. Could not load` : name;
  const many = count > 1;
  const first = Math.max(0, shown - 1);
  const last = Math.min(count - 1, shown + 1);
  const pages: React.ReactNode[] = [];
  for (let i = first; i <= last; i += 1) {
    const key = pageKey(photos[i], i);
    pages.push(
      <ViewerPage
        key={`${key}#${attempts[key] ?? 0}`}
        photo={photos[i]}
        index={i}
        pageKey={key}
        width={width}
        height={height}
        current={i === shown}
        scale={scale}
        x={x}
        y={y}
        onStatus={onStatus}
        onNatural={onNatural}
        testID={testID}
      />,
    );
  }

  const canMarkUp = onAnnotate !== undefined && photo !== undefined && photo.markable !== false;

  return (
    <View testID={testID} style={styles.fill} accessibilityViewIsModal onAccessibilityEscape={onClose} pointerEvents={open ? 'auto' : 'none'}>
      <StatusBar hidden animated />
      <Animated.View testID={`${testID}-backdrop`} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.black, backdropStyle]} />

      {/* Close is first in the tree, so it is first for a screen reader on both platforms; it is drawn over the photo by its z-index. */}
      <Animated.View pointerEvents="box-none" style={[styles.top, { paddingTop: insets.top + space.sm, paddingHorizontal: space.gutter }, chromeStyle]}>
        <PressableScale
          ref={closeRef}
          testID={`${testID}-close`}
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          scaleTo={0.92}
          style={styles.close}
        >
          <Icon name="x" size={22} color={INK} strokeWidth="strong" />
        </PressableScale>
      </Animated.View>

      <GestureDetector gesture={motion.gesture}>
        <Animated.View
          testID={`${testID}-stage`}
          accessible
          accessibilityRole={many ? 'adjustable' : 'image'}
          accessibilityLabel={many ? 'Photos' : spoken}
          accessibilityValue={many ? { text: spoken } : undefined}
          accessibilityActions={[
            ...(many ? [{ name: 'increment' }, { name: 'decrement' }] : []),
            { name: 'zoomIn', label: 'Zoom in' },
            { name: 'zoomOut', label: 'Zoom out' },
          ]}
          onAccessibilityAction={onAction}
          style={[styles.fill, stageStyle]}
        >
          <Animated.View testID={`${testID}-pager`} style={[{ width: width * count, height }, pagerStyle]}>
            {pages}
          </Animated.View>
        </Animated.View>
      </GestureDetector>

      {currentStatus === 'loading' ? (
        <View testID={`${testID}-loading`} pointerEvents="none" style={styles.centre}>
          <Spinner size={30} thickness={3} color={INK} />
        </View>
      ) : null}
      {currentStatus === 'error' ? (
        <View testID={`${testID}-error`} pointerEvents="box-none" accessibilityLiveRegion="polite" style={styles.centre}>
          <Icon name="alert" size={30} color={INK} strokeWidth="strong" />
          <Text role="callout" style={styles.errorText}>
            {PHOTO_LOAD_ERROR_TITLE}
          </Text>
          <PressableScale testID={`${testID}-retry`} accessibilityRole="button" accessibilityLabel="Try loading this photo again" onPress={retry} style={styles.pill}>
            <Text role="callout" weight="medium" style={styles.pillText}>
              {PHOTO_RETRY_LABEL}
            </Text>
          </PressableScale>
        </View>
      ) : null}

      <Animated.View pointerEvents="box-none" style={[styles.bottom, { paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.gutter, gap: space.sm }, chromeStyle]}>
        {photo?.caption ? (
          <View style={styles.captionBox}>
            <Text role="subhead" testID={`${testID}-caption`} style={styles.captionText}>
              {photo.caption}
            </Text>
          </View>
        ) : null}
        {canMarkUp ? (
          <PressableScale
            testID={`${testID}-annotate`}
            accessibilityRole="button"
            accessibilityLabel={MARK_UP_LABEL}
            onPress={() => onAnnotate(shown)}
            style={styles.pill}
          >
            <Icon name="pencil" size={18} color={INK} strokeWidth="strong" />
            <Text role="callout" weight="medium" style={styles.pillText}>
              {MARK_UP_LABEL}
            </Text>
          </PressableScale>
        ) : null}
        {many ? (
          // The stage already says "Photo 2 of 5" to a screen reader, so the written count is for the eye only.
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.counter}>
            <Text role="subhead" tabular testID={`${testID}-count`} style={styles.captionText}>
              {`${shown + 1} of ${count}`}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

const HIT = 44;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  black: { backgroundColor: BLACK },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, alignItems: 'flex-end' },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 2, alignItems: 'center' },
  close: {
    width: HIT,
    height: HIT,
    borderRadius: HIT / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SCRIM,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: RIM,
  },
  centre: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  errorText: { color: INK, textAlign: 'center' },
  pill: {
    minHeight: HIT,
    minWidth: HIT,
    paddingHorizontal: 18,
    borderRadius: HIT / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: SCRIM,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: RIM,
  },
  pillText: { color: INK },
  captionBox: { maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: SCRIM },
  captionText: { color: INK, textAlign: 'center' },
  counter: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: SCRIM },
});
