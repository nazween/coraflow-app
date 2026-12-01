/**
 * The things the pulled-down Home sky draws: a cloud, a seabird, the comet and a star. Each is original vector art
 * (react-native-svg) inside a native view, and each moves on the UI thread (Reanimated): the drawing never changes, only the
 * view's position, turn and opacity do, so a frame costs a few transform updates and no redraw.
 *
 * Each takes the shared values of the pull from `PullSky` and reads them in its own animated style.
 */
import React from 'react';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

import {
  PULL_SPARKLE,
  twinkleOf,
  type PullStar,
} from './pullGeometry';
import {
  BIRD_VIEW,
  CLOUD_LOADING_LIFT,
  CLOUD_VIEW,
  COMET_VIEW,
  cloudHeight,
  cloudX,
  cometAngle,
  cometEnvelope,
  cometHeadX,
  cometHeadY,
  cometTranslate,
  birdX,
  birdY,
  flockEnvelope,
  flockY,
  wingAngle,
  type BirdSpec,
  type CloudSpec,
} from './pullMotion';
import type { SceneLook } from './pullScene';

// ---------------------------------------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------------------------------------

/** A cumulus: a flat base and three round tops, one opaque gradient from light on top to shaded underneath. */
function CloudShape({ id, look, width }: { id: string; look: SceneLook; width: number }) {
  return (
    <Svg width={width} height={cloudHeight(width)} viewBox={`0 0 ${CLOUD_VIEW.width} ${CLOUD_VIEW.height}`}>
      <Defs>
        <LinearGradient id={id} x1={0} y1={4} x2={0} y2={54} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={look.cloudTop} />
          <Stop offset="1" stopColor={look.cloudBottom} />
        </LinearGradient>
      </Defs>
      <G fill={`url(#${id})`}>
        <Ellipse cx={60} cy={43} rx={57} ry={12} />
        <Circle cx={33} cy={35} r={15} />
        <Circle cx={58} cy={26} r={22} />
        <Circle cx={88} cy={35} r={16} />
      </G>
    </Svg>
  );
}

export interface CloudProps {
  cloud: CloudSpec;
  look: SceneLook;
  /** The width of the screen, in points. */
  width: number;
  reveal: SharedValue<number>;
  /** The drift clock, 0 to 1 over `CLOUD_LOOP_MS`. */
  drift: SharedValue<number>;
  /** Where this pull starts the clouds along their laps, 0 to 1. */
  shift: SharedValue<number>;
  loading: SharedValue<number>;
  /** Reduce Motion: the cloud stays where it starts and only fades in with the sky. */
  still: boolean;
  testID: string;
}

/** A soft cloud drifting to the right at the speed of its distance, fading in with the sky. */
export function Cloud({ cloud, look, width, reveal, drift, shift, loading, still, testID }: CloudProps) {
  const style = useAnimatedStyle(() => {
    const x = still ? cloudX(cloud, 0, 0, width) : cloudX(cloud, drift.value, shift.value, width);
    const level = cloud.peak * reveal.value * (1 + CLOUD_LOADING_LIFT * loading.value);
    return { opacity: level > 1 ? 1 : level, transform: [{ translateX: x }] };
  });
  return (
    <Animated.View
      testID={testID}
      style={[{ position: 'absolute', left: 0, top: cloud.y, width: cloud.width, height: cloudHeight(cloud.width) }, style]}
    >
      <CloudShape id={`${testID}-gradient`} look={look} width={cloud.width} />
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Seabirds
// ---------------------------------------------------------------------------------------------------------

const BIRD_STROKE = 1.7;
const BIRD_MIDDLE_X = BIRD_VIEW.width / 2;
const BIRD_MIDDLE_Y = BIRD_VIEW.height / 2;
/** The most opaque a seabird is. */
export const BIRD_PEAK = 0.8;

/** One wing: a single stroke from the body, rising and then dropping at its tip. It turns about the body, the middle of its box. */
function Wing({ side, color }: { side: 'left' | 'right'; color: string }) {
  const d =
    side === 'left'
      ? `M${BIRD_MIDDLE_X} ${BIRD_MIDDLE_Y} Q${BIRD_MIDDLE_X - 4.5} 0.5 1 4`
      : `M${BIRD_MIDDLE_X} ${BIRD_MIDDLE_Y} Q${BIRD_MIDDLE_X + 4.5} 0.5 ${BIRD_VIEW.width - 1} 4`;
  return (
    <Svg width={BIRD_VIEW.width} height={BIRD_VIEW.height} viewBox={`0 0 ${BIRD_VIEW.width} ${BIRD_VIEW.height}`}>
      <Path d={d} stroke={color} strokeWidth={BIRD_STROKE} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

export interface BirdProps {
  bird: BirdSpec;
  /** 1 for left to right. */
  direction: 1 | -1;
  look: SceneLook;
  width: number;
  reveal: SharedValue<number>;
  /** How far across the flock is, 0 to 1. */
  flyby: SharedValue<number>;
  /** The roll of this pull for the leader's height, 0 to 1. */
  roll: SharedValue<number>;
  testID: string;
}

const WING_BOX = { position: 'absolute', left: 0, top: 0, width: BIRD_VIEW.width, height: BIRD_VIEW.height } as const;

/** A seabird of the flock: its two wings beat, and it follows the flock across the sky. */
export function Bird({ bird, direction, look, width, reveal, flyby, roll, testID }: BirdProps) {
  const frame = useAnimatedStyle(() => {
    const progress = flyby.value;
    return {
      opacity: BIRD_PEAK * reveal.value * flockEnvelope(progress),
      transform: [
        { translateX: birdX(bird, progress, direction, width) - BIRD_MIDDLE_X },
        { translateY: birdY(bird, progress, flockY(roll.value)) - BIRD_MIDDLE_Y },
        { scale: bird.scale },
      ],
    };
  });
  // A wing turned clockwise lifts the left tip; the right wing mirrors it.
  const left = useAnimatedStyle(() => ({ transform: [{ rotate: `${wingAngle(bird, flyby.value)}deg` }] }));
  const right = useAnimatedStyle(() => ({ transform: [{ rotate: `${-wingAngle(bird, flyby.value)}deg` }] }));
  return (
    <Animated.View
      testID={testID}
      style={[{ position: 'absolute', left: 0, top: 0, width: BIRD_VIEW.width, height: BIRD_VIEW.height }, frame]}
    >
      <Animated.View testID={`${testID}-wing-left`} style={[WING_BOX, left]}>
        <Wing side="left" color={look.bird} />
      </Animated.View>
      <Animated.View testID={`${testID}-wing-right`} style={[WING_BOX, right]}>
        <Wing side="right" color={look.bird} />
      </Animated.View>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------------------------
// The comet
// ---------------------------------------------------------------------------------------------------------

const { width: COMET_W, height: COMET_H, headX: HEAD_X, headY: HEAD_Y } = COMET_VIEW;

/** A bright head with a glow, and a tail that fades to nothing: two tapered wedges filled with linear gradients. */
function CometShape({ look }: { look: SceneLook }) {
  return (
    <Svg width={COMET_W} height={COMET_H} viewBox={`0 0 ${COMET_W} ${COMET_H}`}>
      <Defs>
        <LinearGradient id="home-pull-comet-tail" x1={HEAD_X} y1={0} x2={COMET_W} y2={0} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={look.cometHead} stopOpacity={0.95} />
          <Stop offset="0.3" stopColor={look.cometTail} stopOpacity={0.55} />
          <Stop offset="1" stopColor={look.cometTail} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="home-pull-comet-veil" x1={HEAD_X} y1={0} x2={COMET_W * 0.8} y2={0} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={look.cometTail} stopOpacity={0.4} />
          <Stop offset="1" stopColor={look.cometTail} stopOpacity={0} />
        </LinearGradient>
        <RadialGradient id="home-pull-comet-head" cx={HEAD_X} cy={HEAD_Y} r={7} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={look.cometHead} stopOpacity={0.9} />
          <Stop offset="0.4" stopColor={look.cometTail} stopOpacity={0.45} />
          <Stop offset="1" stopColor={look.cometTail} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Path d={`M${HEAD_X} ${HEAD_Y - 4.4} L${COMET_W * 0.8} ${HEAD_Y} L${HEAD_X} ${HEAD_Y + 4.4} Z`} fill="url(#home-pull-comet-veil)" />
      <Path d={`M${HEAD_X} ${HEAD_Y - 1.7} L${COMET_W} ${HEAD_Y} L${HEAD_X} ${HEAD_Y + 1.7} Z`} fill="url(#home-pull-comet-tail)" />
      <Circle cx={HEAD_X} cy={HEAD_Y} r={7} fill="url(#home-pull-comet-head)" />
      <Circle cx={HEAD_X} cy={HEAD_Y} r={2.4} fill={look.cometHead} />
    </Svg>
  );
}

export interface CometProps {
  look: SceneLook;
  width: number;
  reveal: SharedValue<number>;
  /** How far along its way the comet is, 0 to 1. */
  flyby: SharedValue<number>;
  /** The two rolls of this pull: how high it enters, and how steep its way is. */
  rollHeight: SharedValue<number>;
  rollAngle: SharedValue<number>;
  testID: string;
}

/** The comet: it streaks diagonally across once per pull, head first, at a height and a slope that change from pull to pull. */
export function Comet({ look, width, reveal, flyby, rollHeight, rollAngle, testID }: CometProps) {
  const style = useAnimatedStyle(() => {
    const progress = flyby.value;
    const angle = cometAngle(rollHeight.value, rollAngle.value, width);
    const place = cometTranslate(cometHeadX(progress, width), cometHeadY(rollHeight.value, rollAngle.value, progress), angle);
    return {
      opacity: reveal.value * cometEnvelope(progress),
      transform: [{ translateX: place.x }, { translateY: place.y }, { rotate: `${-angle}deg` }],
    };
  });
  return (
    <Animated.View testID={testID} style={[{ position: 'absolute', left: 0, top: 0, width: COMET_W, height: COMET_H }, style]}>
      <CometShape look={look} />
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Stars
// ---------------------------------------------------------------------------------------------------------

export interface StarProps {
  star: PullStar;
  peak: number;
  width: number;
  reveal: SharedValue<number>;
  clock: SharedValue<number>;
  loading: SharedValue<number>;
  still: boolean;
  testID: string;
}

/** One star: it fades in as the sky opens and twinkles on the shared clock; the refresh makes it flash a little deeper. */
export function Star({ star, peak, width, reveal, clock, loading, still, testID }: StarProps) {
  const style = useAnimatedStyle(() => {
    // Under Reduce Motion a star only fades in with the sky; it holds a steady, slightly dimmed brightness.
    const level = still ? 0.8 : 0.35 - 0.15 * loading.value + (0.65 + 0.15 * loading.value) * twinkleOf(clock.value, star.rate, star.phase);
    return { opacity: peak * reveal.value * level };
  });
  return (
    <Animated.View
      testID={testID}
      style={[
        {
          position: 'absolute',
          left: star.x * width,
          top: star.y,
          width: star.size,
          height: star.size,
          borderRadius: star.size / 2,
          backgroundColor: PULL_SPARKLE,
        },
        style,
      ]}
    />
  );
}
