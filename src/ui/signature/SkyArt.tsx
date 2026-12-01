import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  Extrapolation,
  ReduceMotion,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { SKY_METRICS, SKY_NAMES, duration, parseColor, useTheme, type SkyName, type SkyPalette } from '@/ui/theme';

import {
  ARC_DISTANCE,
  ARC_X,
  ARC_Y,
  GLINTS,
  GLINT_HEIGHT,
  GLINT_LOOP_MS,
  GLINT_MAX_OPACITY,
  GLINT_MIN_OPACITY,
  GLINT_TRAVEL,
  GLOW,
  SEA_HAIRLINE,
  SPARKLE,
  STARS,
  STAR_SIZE,
  SUN_RADIUS,
  VILLAS,
  VILLA_SHAPES,
  haloStops,
  starOpacity,
} from './skyGeometry';

const SKY_H = SKY_METRICS.skyHeight;
const SEA_H = SKY_METRICS.seaHeight;

/** The mockup's ".sky .sk" cross-fade: ease-in-out, and the old sky stays until the new one is fully in. */
const FADE_IN = { duration: duration.sky, easing: Easing.inOut(Easing.ease), reduceMotion: ReduceMotion.Never };
/** The sun's glide: the mockup's 1.8 s on cubic-bezier(.45,.05,.25,1), 1.5 times the cross-fade. */
const SUN_TRAVEL = { duration: duration.sky * 1.5, easing: Easing.bezier(0.45, 0.05, 0.25, 1), reduceMotion: ReduceMotion.Never };
const SNAP = { duration: 0, reduceMotion: ReduceMotion.Never };
const LOOP = { duration: GLINT_LOOP_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never };

type Progress = Record<SkyName, SharedValue<number>>;

/**
 * How far each of the three skies is faded in. The sky that is showing fades in over `duration.sky` on top; the
 * others stay where they are until it is done and then drop to nothing, as the mockup does (so two skies never
 * show through each other). Under Reduce Motion the change is instant.
 */
function useLayerProgress(name: SkyName, reduceMotion: boolean): Progress {
  const morning = useSharedValue(name === 'morning' ? 1 : 0);
  const midday = useSharedValue(name === 'midday' ? 1 : 0);
  const evening = useSharedValue(name === 'evening' ? 1 : 0);
  const progress = useMemo<Progress>(() => ({ morning, midday, evening }), [morning, midday, evening]);

  useEffect(() => {
    for (const layer of SKY_NAMES) {
      const value = progress[layer];
      if (reduceMotion) {
        cancelAnimation(value);
        value.set(layer === name ? 1 : 0);
      } else if (layer === name) {
        value.set(withTiming(1, FADE_IN));
      } else {
        value.set(withDelay(duration.sky, withTiming(0, SNAP), ReduceMotion.Never));
      }
    }
  }, [name, reduceMotion, progress]);

  return progress;
}

/** One sky's layer: fills the art and shows as far as its progress. The one that is showing is drawn on top. */
function StateLayer({ progress, active, testID, children }: { progress: SharedValue<number>; active: boolean; testID: string; children?: React.ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: progress.value }));
  return (
    <Animated.View testID={testID} pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: active ? 2 : 1 }, style]}>
      {children}
    </Animated.View>
  );
}

/** "rgba(...)" as the colour and the opacity an SVG stop takes. */
function svgPaint(color: string): { color: string; opacity: number } {
  const { r, g, b, a } = parseColor(color);
  return { color: `rgb(${r},${g},${b})`, opacity: a };
}

function Stars({ opacity, scale }: { opacity: number; scale: number }) {
  return (
    <View testID="sky-stars" pointerEvents="none" style={StyleSheet.absoluteFill}>
      {STARS.map((star, index) => (
        <View
          key={`${star.x}-${star.y}`}
          style={{
            position: 'absolute',
            left: star.x * scale,
            top: star.y,
            width: STAR_SIZE,
            height: STAR_SIZE,
            borderRadius: STAR_SIZE / 2,
            backgroundColor: SPARKLE,
            opacity: starOpacity(index, opacity),
          }}
        />
      ))}
    </View>
  );
}

function Villas({ color }: { color: string }) {
  const { waterline, roofs, bodies } = VILLA_SHAPES;
  return (
    <Svg
      width={VILLAS.width}
      height={VILLAS.height}
      viewBox={`0 0 ${VILLAS.width} ${VILLAS.height}`}
      style={{ position: 'absolute', left: VILLAS.x, top: VILLAS.y }}
    >
      <Rect {...waterline} fill={color} />
      {roofs.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
      {bodies.map(({ body, stilts }) => (
        <React.Fragment key={body.x}>
          <Rect {...body} fill={color} />
          {stilts.map((stilt) => (
            <Rect key={stilt.x} {...stilt} fill={color} />
          ))}
        </React.Fragment>
      ))}
    </Svg>
  );
}

/** The soft shimmer on the water under the sun (".sea .glow"). */
function Glow({ x, color, id }: { x: number; color: string; id: string }) {
  const paint = svgPaint(color);
  return (
    <Svg
      width={GLOW.width}
      height={GLOW.height}
      style={{ position: 'absolute', left: x - GLOW.width / 2, top: GLOW.top }}
    >
      <Defs>
        <RadialGradient id={id} cx={GLOW.width / 2} cy={GLOW.height / 2} rx={GLOW.width / 2} ry={GLOW.height / 2} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={paint.color} stopOpacity={paint.opacity} />
          <Stop offset="1" stopColor={paint.color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={GLOW.width / 2} cy={GLOW.height / 2} rx={GLOW.width / 2} ry={GLOW.height / 2} fill={`url(#${id})`} />
    </Svg>
  );
}

/** The sun as one state draws it: the glow, the ring and the disc, centred in a square of `box` points. */
function SunLook({ palette, box, id }: { palette: SkyPalette['sun']; box: number; id: string }) {
  const halo = useMemo(() => haloStops(palette.halo.spread, palette.halo.blur), [palette.halo.spread, palette.halo.blur]);
  const glow = svgPaint(palette.halo.color);
  const centre = box / 2;
  return (
    <Svg width={box} height={box} viewBox={`0 0 ${box} ${box}`}>
      <Defs>
        <RadialGradient id={id} cx={centre} cy={centre} r={halo.radius} gradientUnits="userSpaceOnUse">
          {halo.stops.map((stop) => (
            <Stop key={stop.offset} offset={String(stop.offset)} stopColor={glow.color} stopOpacity={glow.opacity * stop.opacity} />
          ))}
        </RadialGradient>
      </Defs>
      <Circle cx={centre} cy={centre} r={halo.radius} fill={`url(#${id})`} />
      <Circle cx={centre} cy={centre} r={SUN_RADIUS + palette.ring.spread} fill={palette.ring.color} />
      <Circle cx={centre} cy={centre} r={SUN_RADIUS} fill={palette.fill} />
    </Svg>
  );
}

/** A look that fades with its sky; the sky that is showing is drawn on top, so a new look fades in over the old one. */
function Fade({ progress, active, testID, children }: { progress: SharedValue<number>; active: boolean; testID?: string; children: React.ReactNode }) {
  const style = useAnimatedStyle(() => ({ opacity: progress.value }));
  return (
    <Animated.View testID={testID} pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: active ? 2 : 1 }, style]}>
      {children}
    </Animated.View>
  );
}

/**
 * The sun. It glides along its arc to the position of the new sky while its colours fade from one state's look to
 * the next. Under Reduce Motion it is simply where the sky says.
 */
function Sun({ name, palettes, scale, progress, reduceMotion }: { name: SkyName; palettes: Readonly<Record<SkyName, SkyPalette>>; scale: number; progress: Progress; reduceMotion: boolean }) {
  const box = useMemo(
    () => 2 * Math.ceil(Math.max(...SKY_NAMES.map((n) => haloStops(palettes[n].sun.halo.spread, palettes[n].sun.halo.blur).radius))),
    [palettes],
  );
  const half = box / 2;
  const distance = useSharedValue(palettes[name].sun.distance);
  const target = palettes[name].sun.distance;

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(distance);
      distance.value = target;
    } else {
      distance.value = withTiming(target, SUN_TRAVEL);
    }
  }, [target, reduceMotion, distance]);

  const style = useAnimatedStyle(() => {
    const along = distance.value;
    return {
      transform: [
        { translateX: interpolate(along, ARC_DISTANCE as number[], ARC_X as number[], Extrapolation.CLAMP) * scale - half },
        { translateY: interpolate(along, ARC_DISTANCE as number[], ARC_Y as number[], Extrapolation.CLAMP) - half },
      ],
    };
  });

  return (
    <Animated.View testID="sky-sun" pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: box, height: box }, style]}>
      {SKY_NAMES.map((layer) => (
        <Fade key={layer} testID={`sky-sun-look-${layer}`} progress={progress[layer]} active={layer === name}>
          <SunLook palette={palettes[layer].sun} box={box} id={`sky-sun-${layer}`} />
        </Fade>
      ))}
    </Animated.View>
  );
}

function Glint({ clock, x, y, width, phase, scale, testID }: { clock: SharedValue<number>; x: number; y: number; width: number; phase: number; scale: number; testID: string }) {
  const style = useAnimatedStyle(() => {
    // A smooth swing between 0 and 1 once per loop: the mockup's "ease-in-out infinite alternate", offset by its delay.
    const swing = 0.5 - 0.5 * Math.cos(2 * Math.PI * ((clock.value + phase) % 1));
    return {
      opacity: GLINT_MIN_OPACITY + (GLINT_MAX_OPACITY - GLINT_MIN_OPACITY) * swing,
      transform: [{ translateX: GLINT_TRAVEL * swing }],
    };
  });
  return (
    <Animated.View
      testID={testID}
      pointerEvents="none"
      style={[
        { position: 'absolute', left: x * scale, top: SKY_H + y, width, height: GLINT_HEIGHT, borderRadius: GLINT_HEIGHT / 2, backgroundColor: SEA_HAIRLINE },
        style,
      ]}
    />
  );
}

export interface SkyArtProps {
  /** The sky that shows. */
  name: SkyName;
  /** The width the art is drawn at; its horizontal positions are scaled from the mockup's 393 pt. */
  width: number;
}

/**
 * The picture of the Home sky, 344 pt high: the three skies with the stars of the evening, the sun, the sea with
 * its glow, the glints and the villas. Decorative only: the Sky that holds it hides it from screen readers.
 * The layers, bottom to top: skies, sun, seas, hairline and glints, villas.
 */
export function SkyArt({ name, width }: SkyArtProps) {
  const { sky: palettes, reduceMotion } = useTheme();
  const scale = width / SKY_METRICS.referenceWidth;
  const progress = useLayerProgress(name, reduceMotion);
  const clock = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(clock);
      clock.value = 0;
      return undefined;
    }
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, LOOP), -1, false, undefined, ReduceMotion.Never);
    return () => cancelAnimation(clock);
  }, [reduceMotion, clock]);

  return (
    <>
      <View style={[StyleSheet.absoluteFill, { zIndex: 1 }]} pointerEvents="none">
        {SKY_NAMES.map((layer) => {
          const palette = palettes[layer];
          return (
            <StateLayer key={layer} testID={`sky-layer-${layer}`} progress={progress[layer]} active={layer === name}>
              <LinearGradient
                colors={palette.sky.colors}
                locations={palette.sky.locations}
                style={{ position: 'absolute', left: 0, right: 0, top: 0, height: SKY_H }}
              />
              {palette.stars > 0 ? <Stars opacity={palette.stars} scale={scale} /> : null}
            </StateLayer>
          );
        })}
      </View>

      <View style={[StyleSheet.absoluteFill, { zIndex: 3 }]} pointerEvents="none">
        <Sun name={name} palettes={palettes} scale={scale} progress={progress} reduceMotion={reduceMotion} />
      </View>

      <View style={[StyleSheet.absoluteFill, { zIndex: 4 }]} pointerEvents="none">
        {SKY_NAMES.map((layer) => {
          const palette = palettes[layer];
          return (
            <StateLayer key={layer} testID={`sky-sea-${layer}`} progress={progress[layer]} active={layer === name}>
              <View style={{ position: 'absolute', left: 0, right: 0, top: SKY_H, height: SEA_H }}>
                <LinearGradient colors={palette.sea.colors} locations={palette.sea.locations} style={StyleSheet.absoluteFill} />
                <Glow x={palette.glow.x * scale} color={palette.glow.color} id={`sky-glow-${layer}`} />
              </View>
            </StateLayer>
          );
        })}
      </View>

      <View style={[StyleSheet.absoluteFill, { zIndex: 5 }]} pointerEvents="none">
        <View style={{ position: 'absolute', left: 0, right: 0, top: SKY_H, height: 1, backgroundColor: SEA_HAIRLINE }} />
        {GLINTS.map((glint, index) => (
          <Glint key={glint.x} testID={`sky-glint-${index}`} clock={clock} scale={scale} {...glint} />
        ))}
      </View>

      <View style={[StyleSheet.absoluteFill, { zIndex: 6 }]} pointerEvents="none">
        {SKY_NAMES.map((layer) => (
          <StateLayer key={layer} testID={`sky-villas-${layer}`} progress={progress[layer]} active={layer === name}>
            <Villas color={palettes[layer].villas} />
          </StateLayer>
        ))}
      </View>
    </>
  );
}
