/**
 * A stand-in for `@shopify/react-native-skia`, for the tests of this folder (it is only ever imported by tests).
 *
 *     jest.mock('@shopify/react-native-skia', () => require('../testing/skiaFake').skiaModule);
 *     const fake = require('../testing/skiaFake') as typeof import('../testing/skiaFake');
 *
 * `Canvas` and `Path` draw plain views you can look at (`testID="skia-path"` carries the SVG text as `accessibilityLabel`
 * data in its `path` prop), and the off-screen surface records what was drawn and answers with a "PNG" whose length follows
 * the number of pixels, so the size cap can be tested without a phone.
 */
import React from 'react';
import { View } from 'react-native';

export interface DrawnPicture {
  width: number;
  height: number;
  cleared: unknown;
  paths: string[];
  inkColor: unknown;
  strokeWidth: number;
}

/** Every picture drawn since the last `reset()`. */
export const drawn: DrawnPicture[] = [];

const state = { bytesPerPixel: 0.05, noSurface: false };

export function reset(): void {
  drawn.length = 0;
  state.bytesPerPixel = 0.05;
  state.noSurface = false;
}

/** How many bytes of "PNG" each pixel of the next pictures costs. */
export function setBytesPerPixel(value: number): void {
  state.bytesPerPixel = value;
}

/** Makes `MakeOffscreen` and `Make` answer null, as a phone that cannot draw would. */
export function setNoSurface(value: boolean): void {
  state.noSurface = value;
}

function makeSurface(width: number, height: number) {
  if (state.noSurface) return null;
  const picture: DrawnPicture = { width, height, cleared: null, paths: [], inkColor: null, strokeWidth: 0 };
  drawn.push(picture);
  return {
    getCanvas: () => ({
      clear: (color: unknown) => {
        picture.cleared = color;
      },
      drawPath: (path: { svg: string }, paint: { color: unknown; width: number }) => {
        picture.paths.push(path.svg);
        picture.inkColor = paint.color;
        picture.strokeWidth = paint.width;
      },
    }),
    flush: () => undefined,
    makeImageSnapshot: () => ({
      encodeToBase64: () => 'A'.repeat(Math.ceil((Math.round(width * height * state.bytesPerPixel) * 4) / 3)),
      dispose: () => undefined,
    }),
    dispose: () => undefined,
  };
}

interface CanvasProps {
  children?: React.ReactNode;
  style?: unknown;
}

function Canvas({ children, style }: CanvasProps) {
  return (
    <View testID="skia-canvas" style={style as never}>
      {children}
    </View>
  );
}

interface PathProps {
  path: string;
  color?: string;
  strokeWidth?: number;
}

function Path({ path, color, strokeWidth }: PathProps) {
  return <View testID="skia-path" {...({ path, color, strokeWidth } as object)} />;
}

export const skiaModule = {
  Canvas,
  Path,
  ImageFormat: { PNG: 4 },
  PaintStyle: { Stroke: 1 },
  StrokeCap: { Round: 1 },
  StrokeJoin: { Round: 1 },
  Skia: {
    Surface: { MakeOffscreen: makeSurface, Make: makeSurface },
    Color: (value: string) => `color(${value})`,
    Path: { MakeFromSVGString: (svg: string) => ({ svg }) },
    Paint: () => {
      const paint = { color: null as unknown, width: 0 };
      return Object.assign(paint, {
        setAntiAlias: () => undefined,
        setStyle: () => undefined,
        setStrokeCap: () => undefined,
        setStrokeJoin: () => undefined,
        setStrokeWidth: (w: number) => {
          paint.width = w;
        },
        setColor: (c: unknown) => {
          paint.color = c;
        },
      });
    },
  },
};
