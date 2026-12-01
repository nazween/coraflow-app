import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Canvas, Path } from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { Icon, LinkButton, Text, toneColor, useTheme } from '@/ui';

import {
  exportSignature,
  strokePath,
  type SignaturePoint,
  type SignatureStroke,
} from './signatureExport';
import { useDebouncedCallback } from './useDebouncedCallback';

/** The default line width on the pad, in points. It is also the width in the picture, enlarged with it. */
export const SIGNATURE_STROKE_WIDTH = 3;
/** The default height of the pad. A little taller than a finger-wide signature needs, so a long name fits. */
export const SIGNATURE_PAD_HEIGHT = 200;
/** A point closer than this to the last one adds nothing the eye can see. */
const MIN_STEP = 1;
/** `onChange` waits this long after a stroke ends, so a quick second stroke does not draw the picture twice. */
export const SIGNATURE_CHANGE_DELAY_MS = 150;

export const SIGNATURE_LABEL = 'Signature pad';
export const SIGNATURE_HINT = 'Draw your signature on the pad with one finger. Use the Clear signature button to start again.';

/** What a screen can ask of the pad. */
export interface SignaturePadHandle {
  /** Wipes the pad. `onChange` is told with null. */
  clear(): void;
  /** Whether nothing is drawn. Always current: it is true again as soon as `clear()` returns. */
  isEmpty(): boolean;
  /**
   * The signature as "data:image/png;base64,...": black ink on a transparent background, at most 1200 pixels wide and 200 KB,
   * drawn smaller until it fits. Resolves null when the pad is empty. Rejects with a sentence a person can read when the
   * signature is too detailed to shrink to the limit.
   */
  toDataUrl(): Promise<string | null>;
}

export interface SignaturePadProps {
  /**
   * Called a moment after each stroke ends with the new signature as a PNG data URL, and at once with null when the pad is
   * cleared. A signature too detailed to send is not reported here: `toDataUrl()` says so when asked.
   */
  onChange?: (dataUrl: string | null) => void;
  /**
   * True while a finger is drawing, false after. A pad inside a scrolling screen turns the scrolling off while it is true:
   *
   *     <ScrollView scrollEnabled={!drawing}> ... <SignaturePad onDrawingChange={setDrawing} /> </ScrollView>
   */
  onDrawingChange?: (drawing: boolean) => void;
  /** Height of the drawing area. Default 200. */
  height?: number;
  /** Width of the line, in points. Default 3. */
  strokeWidth?: number;
  /** What the empty pad says. Default "Sign here". */
  placeholder?: string;
  /** Greyed out, and ignores fingers. */
  disabled?: boolean;
  /** What a screen reader calls the pad. Default "Signature pad". */
  accessibilityLabel?: string;
  /** Placement: margins, width. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const StrokeView = memo(function StrokeView({ points, color, width }: { points: SignatureStroke; color: string; width: number }) {
  return <Path path={strokePath(points)} style="stroke" strokeWidth={width} strokeCap="round" strokeJoin="round" color={color} />;
});

/**
 * A pad to sign on with one finger (Skia). It is a card-coloured area with a signing line and the theme's text colour as ink,
 * so it reads in light and dark. What it hands out is drawn again from the strokes in black on a transparent background,
 * because the server wants black ink whatever the screen looks like.
 *
 *     const pad = useRef<SignaturePadHandle>(null);
 *     <SignaturePad ref={pad} onChange={(url) => setSigned(url !== null)} />
 *     const url = await pad.current?.toDataUrl();   // null when empty
 *
 * A screen reader hears "Signature pad", whether it is empty or signed, and how to clear it. Drawing itself needs a finger
 * on the glass: the Clear button and `toDataUrl()` are the parts that work without one, and a screen that offers "Use my last
 * signature" gives a way through that needs no drawing. No haptic is played while drawing (it would buzz on every stroke).
 */
export const SignaturePad = forwardRef<SignaturePadHandle, SignaturePadProps>(function SignaturePad(
  {
    onChange,
    onDrawingChange,
    height = SIGNATURE_PAD_HEIGHT,
    strokeWidth = SIGNATURE_STROKE_WIDTH,
    placeholder = 'Sign here',
    disabled = false,
    accessibilityLabel = SIGNATURE_LABEL,
    style,
    testID = 'signature-pad',
  },
  ref,
) {
  const theme = useTheme();
  const { color, radius, space } = theme;

  // The strokes are kept twice: in a ref the handle and the gesture read at once, and in state for drawing.
  const strokesRef = useRef<SignatureStroke[]>([]);
  const liveRef = useRef<SignaturePoint[] | null>(null);
  const [strokes, setStrokes] = useState<SignatureStroke[]>([]);
  const [live, setLive] = useState<SignatureStroke | null>(null);

  // The newest callbacks and line width, handed over after each render so that the gesture and the timers never use old ones.
  const onChangeRef = useRef(onChange);
  const onDrawingRef = useRef(onDrawingChange);
  const widthRef = useRef(strokeWidth);
  useEffect(() => {
    onChangeRef.current = onChange;
    onDrawingRef.current = onDrawingChange;
    widthRef.current = strokeWidth;
  });

  // The picture is cached until the strokes change, so asking twice draws once.
  const version = useRef(0);
  const cache = useRef<{ version: number; url: string | null } | null>(null);

  const toDataUrl = useCallback(async (): Promise<string | null> => {
    if (strokesRef.current.length === 0) return null;
    if (cache.current && cache.current.version === version.current) return cache.current.url;
    const url = exportSignature(strokesRef.current, { strokeWidth: widthRef.current });
    cache.current = { version: version.current, url };
    return url;
  }, []);

  // Tells onChange about the picture a moment after the last stroke, and drops an answer that a newer stroke or a clear overtook.
  const sequence = useRef(0);
  const announce = useDebouncedCallback(() => {
    const mine = ++sequence.current;
    // Nobody listens: skip the export (a Skia redraw and a PNG encode on the JS thread) until someone calls toDataUrl().
    if (!onChangeRef.current) return;
    void toDataUrl().then(
      (url) => {
        if (mine === sequence.current && url !== null) onChangeRef.current?.(url);
      },
      () => {
        // Too detailed to send: `toDataUrl()` reports it to whoever asks.
      },
    );
  }, SIGNATURE_CHANGE_DELAY_MS);

  const clear = useCallback(() => {
    announce.cancel();
    sequence.current += 1;
    const drawing = liveRef.current !== null;
    const had = strokesRef.current.length > 0 || drawing;
    strokesRef.current = [];
    liveRef.current = null;
    version.current += 1;
    cache.current = null;
    setStrokes([]);
    setLive(null);
    if (had) onChangeRef.current?.(null);
    // Cleared in the middle of a stroke (a second finger on Clear, or the screen calling ref.clear()): the finger's lift
    // will find no stroke, so the end of drawing is reported here, or a ScrollView locked with it would stay locked.
    if (drawing) onDrawingRef.current?.(false);
  }, [announce]);

  useImperativeHandle(ref, () => ({ clear, isEmpty: () => strokesRef.current.length === 0 && liveRef.current === null, toDataUrl }), [clear, toDataUrl]);

  useEffect(() => () => announce.cancel(), [announce]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('signature-pad-pan')
        .enabled(!disabled)
        .maxPointers(1)
        .minDistance(0)
        .shouldCancelWhenOutside(false)
        .runOnJS(true)
        .onBegin((event) => {
          liveRef.current = [{ x: event.x, y: event.y }];
          announce.cancel();
          setLive(liveRef.current.slice());
          onDrawingRef.current?.(true);
        })
        .onUpdate((event) => {
          const points = liveRef.current;
          if (!points) return;
          const last = points[points.length - 1];
          if (Math.abs(event.x - last.x) < MIN_STEP && Math.abs(event.y - last.y) < MIN_STEP) return;
          points.push({ x: event.x, y: event.y });
          setLive(points.slice());
        })
        .onFinalize(() => {
          const points = liveRef.current;
          liveRef.current = null;
          if (!points) return;
          strokesRef.current = [...strokesRef.current, points];
          version.current += 1;
          setStrokes(strokesRef.current);
          setLive(null);
          onDrawingRef.current?.(false);
          announce();
        }),
    [disabled, announce],
  );

  const empty = strokes.length === 0 && live === null;
  const ink = color.text;

  return (
    <View testID={testID} style={style}>
      <View
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={SIGNATURE_HINT}
        accessibilityValue={{ text: empty ? 'Empty' : 'Signed' }}
        accessibilityState={{ disabled }}
        style={[
          styles.pad,
          {
            height,
            borderRadius: radius.field,
            backgroundColor: color.card,
            borderColor: color.sep,
            opacity: disabled ? 0.55 : 1,
          },
        ]}
      >
        <GestureDetector gesture={pan}>
          <View collapsable={false} style={StyleSheet.absoluteFill} testID={`${testID}-surface`}>
            <Canvas style={StyleSheet.absoluteFill}>
              {strokes.map((points, index) => (
                <StrokeView key={index} points={points} color={ink} width={strokeWidth} />
              ))}
              {live ? <StrokeView key="live" points={live} color={ink} width={strokeWidth} /> : null}
            </Canvas>
          </View>
        </GestureDetector>

        {/* The signing line, and the cross that says where to start. It is never part of the picture. */}
        <View pointerEvents="none" style={[styles.line, { left: space.lg, right: space.lg, bottom: space.xxl + space.sm, backgroundColor: color.lineStrong }]} />
        <View pointerEvents="none" style={[styles.cross, { left: space.lg, bottom: space.xxl + space.sm + 4 }]}>
          <Icon name="x" size={14} color={toneColor(theme, 'muted')} strokeWidth="strong" />
        </View>
        {empty ? (
          <View pointerEvents="none" style={styles.placeholder}>
            <Text role="callout" tone="muted" testID="signature-placeholder">
              {placeholder}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.actions, { marginTop: space.xs }]}>
        <LinkButton
          label="Clear"
          accessibilityLabel="Clear signature"
          icon="undo"
          disabled={disabled || empty}
          onPress={clear}
          testID={`${testID}-clear`}
        />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  pad: {
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  line: {
    position: 'absolute',
    height: StyleSheet.hairlineWidth * 2,
  },
  cross: {
    position: 'absolute',
  },
  placeholder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
