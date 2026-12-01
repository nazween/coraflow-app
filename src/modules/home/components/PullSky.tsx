import React, { useEffect, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useScreenScroll } from '@/ui';
import { SKY_METRICS, useTheme, type SkyName } from '@/ui/theme';

import { Bird, Cloud, Comet, Star } from './SceneArt';
import {
  LOADING_IN_MS,
  LOADING_OUT_MS,
  PULL_ART_HEIGHT,
  PULL_CLOCK_MS,
  PULL_FILL_HEIGHT,
  PULL_FILL_OVERLAP,
  PULL_PASS,
  PULL_STARS,
  pullOf,
  pullStarPeak,
  revealOf,
  sceneLowerOf,
} from './pullGeometry';
import { CLOUD_LOOP_MS, COMET_DELAY_MS, COMET_MS, FLOCK, FLOCK_DELAY_MS, FLOCK_MS } from './pullMotion';
import { FIXED_MINUTE, SCENES, sceneFor, sceneLook, type SceneName } from './pullScene';

const LINEAR_LOOP = { duration: PULL_CLOCK_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never };
const DRIFT_LOOP = { duration: CLOUD_LOOP_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never };

export interface PullSkyProps {
  /** The sky to draw: the hero's, which HomeScroller has already resolved from the phone's clock (or a test's fixed one). */
  name: SkyName;
  /**
   * The scene for the time of day (morning, midday, sunset or night). HomeScroller resolves it from the phone's clock, which is
   * what splits the evening sky into the sunset and the night. Without it, the scene is the one the sky itself stands for.
   */
  scene?: SceneName;
  /** The refresh is running: the scene lifts a little until it ends, then settles back. */
  refreshing?: boolean;
}

/**
 * The sky that fills the space above the hero when Home is pulled down, and the little scene in it. It belongs at the very
 * top of the scrolled content of Home, before the hero (so the hero draws over it), and it draws two things:
 *
 *  - the fill: a solid block in the hero's own top colour, from the hero's top edge up past anything the phone lets you pull.
 *    The iOS bounce shows it where the page background would show. It sits above the content, so it is off screen at rest
 *    and while scrolling, and nothing between the cards is ever covered by it.
 *  - the scene: it follows the time of day. Morning and sunset have soft clouds drifting and a flock of seabirds crossing once;
 *    midday has a few clouds at different distances; the night has the twinkling stars and a comet streaking across once. There
 *    is no sun and no moon. This layer is pinned to the top of the screen while Home is pulled and the hero slides down over
 *    it, so the pull uncovers the sky; the scene fades in and rises as the space opens, plays while the refresh runs, and
 *    fades back as the hero returns.
 *
 * Everything runs on the UI thread from the scroll position, and only while the sky is open. Under Reduce Motion nothing
 * drifts, twinkles or flies: the clouds or the stars stand still and fade in with the pull, and there are no birds or comet.
 * The art is decorative and hidden from screen readers; the refresh itself is the scroll view's RefreshControl, which stays.
 */
export function PullSky({ name, scene: sceneProp, refreshing = false }: PullSkyProps) {
  const theme = useTheme();
  const { reduceMotion } = theme;
  const palette = theme.sky[name];
  const scene = sceneProp ?? sceneFor(name, FIXED_MINUTE[name]);
  const spec = SCENES[scene];
  const look = sceneLook(scene, palette);
  const peak = palette.stars;
  const birds = FLOCK.slice(0, spec.birds);
  const flies = spec.birds > 0 || spec.comet;
  const twinkles = spec.stars;
  const drifts = spec.clouds.length > 0;
  const flightMs = spec.comet ? COMET_MS : FLOCK_MS;
  const flightDelay = spec.comet ? COMET_DELAY_MS : FLOCK_DELAY_MS;

  const screen = useScreenScroll();
  const fallback = useSharedValue(0);
  const scrollY = screen?.scrollY ?? fallback;
  const [width, setWidth] = useState<number>(SKY_METRICS.referenceWidth);
  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setWidth((current) => (Math.abs(current - next) < 0.5 ? current : next));
  };

  const reveal = useDerivedValue(() => revealOf(pullOf(scrollY.value)));
  const clock = useSharedValue(0);
  const drift = useSharedValue(0);
  const shift = useSharedValue(0);
  const loading = useSharedValue(0);
  // The pass of the flock or the comet: 0 before it sets off, 1 when it is gone. `played` makes it once per pull.
  const flyby = useSharedValue(0);
  const played = useSharedValue(0);
  const rollA = useSharedValue(0.5);
  const rollB = useSharedValue(0.5);

  // The refresh: the scene lifts a little while it runs and settles back when it ends.
  useEffect(() => {
    loading.value = withTiming(refreshing ? 1 : 0, {
      duration: refreshing ? LOADING_IN_MS : LOADING_OUT_MS,
      reduceMotion: ReduceMotion.Never,
    });
  }, [refreshing, loading]);

  // How open the sky is: 0 closed, 1 open, 2 open far enough for the flock or the comet to set off (PULL_PASS).
  //
  // The twinkle clock and the drift only run while the sky is open: nothing is animating at rest, nor while a phone without an
  // over-scroll (Android) refreshes, where there is nothing to see. Both start again from 0 on every pull: a cancelled
  // animation leaves its value where it stopped, and `withRepeat` loops from the value it starts at, so without the reset a
  // later pull would make the clock jump back part of a turn (every star snapping at once). The clouds start somewhere else
  // on their laps each pull (`shift`), so the sky is not the same twice.
  //
  // The pass: once the sky is mostly open (and once per pull, see `played`), the flock crosses or the comet streaks, at a height
  // and a slope rolled for this pull. A pass that has not finished when the sky closes is cut short, as everything else is, and
  // is put away, ready for the next pull.
  const openness = useDerivedValue(() => {
    const pull = pullOf(scrollY.value);
    return pull >= PULL_PASS ? 2 : pull > 0.5 ? 1 : 0;
  });
  useAnimatedReaction(
    () => openness.value,
    (now, previous) => {
      if (now === previous) return;
      if (now === 0) {
        cancelAnimation(clock);
        cancelAnimation(drift);
        cancelAnimation(flyby);
        flyby.value = 0;
        played.value = 0;
        return;
      }
      if (reduceMotion) return;
      if ((previous ?? 0) === 0) {
        if (twinkles) {
          clock.value = 0;
          clock.value = withRepeat(withTiming(1, LINEAR_LOOP), -1, false, undefined, ReduceMotion.Never);
        }
        if (drifts) {
          shift.value = Math.random();
          drift.value = 0;
          drift.value = withRepeat(withTiming(1, DRIFT_LOOP), -1, false, undefined, ReduceMotion.Never);
        }
      }
      if (now === 2 && played.value === 0) {
        played.value = 1;
        if (flies) {
          rollA.value = Math.random();
          rollB.value = Math.random();
          flyby.value = 0;
          flyby.value = withDelay(flightDelay, withTiming(1, { duration: flightMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
        }
      }
    },
    [reduceMotion, twinkles, drifts, flies, flightDelay, flightMs],
  );

  useEffect(
    () => () => {
      cancelAnimation(clock);
      cancelAnimation(drift);
      cancelAnimation(flyby);
      cancelAnimation(loading);
    },
    [clock, drift, flyby, loading],
  );

  const pinned = useAnimatedStyle(() => ({ transform: [{ translateY: scrollY.value < 0 ? scrollY.value : 0 }] }));
  // The scene rises into place as the sky opens, out from behind the hero's edge. Under Reduce Motion it only fades.
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: reduceMotion ? 0 : sceneLowerOf(reveal.value) }] }));

  const hidden = {
    pointerEvents: 'none' as const,
    accessible: false,
    accessibilityElementsHidden: true,
    importantForAccessibility: 'no-hide-descendants' as const,
  };

  return (
    <>
      <View
        testID="home-pull-fill"
        {...hidden}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: -PULL_FILL_HEIGHT,
          height: PULL_FILL_HEIGHT + PULL_FILL_OVERLAP,
          backgroundColor: palette.sky.colors[0],
        }}
      />
      <Animated.View
        testID="home-pull-art"
        {...hidden}
        onLayout={onLayout}
        style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: PULL_ART_HEIGHT }, pinned]}
      >
        <Animated.View testID={`home-pull-scene-${scene}`} style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, rise]}>
          {spec.clouds.map((cloud, index) => (
            <Cloud
              key={`${cloud.x}-${cloud.y}`}
              testID={`home-pull-cloud-${index}`}
              cloud={cloud}
              look={look}
              width={width}
              reveal={reveal}
              drift={drift}
              shift={shift}
              loading={loading}
              still={reduceMotion}
            />
          ))}
          {spec.stars
            ? PULL_STARS.map((star, index) => (
                <Star
                  key={`${star.x}-${star.y}`}
                  testID={`home-pull-star-${index}`}
                  star={star}
                  peak={pullStarPeak(index, peak)}
                  width={width}
                  reveal={reveal}
                  clock={clock}
                  loading={loading}
                  still={reduceMotion}
                />
              ))
            : null}
          {reduceMotion
            ? null
            : birds.map((bird, index) => (
                <Bird
                  key={`${bird.dx}-${bird.dy}`}
                  testID={`home-pull-bird-${index}`}
                  bird={bird}
                  direction={spec.direction}
                  look={look}
                  width={width}
                  reveal={reveal}
                  flyby={flyby}
                  roll={rollA}
                />
              ))}
          {reduceMotion || !spec.comet ? null : (
            <Comet testID="home-pull-comet" look={look} width={width} reveal={reveal} flyby={flyby} rollHeight={rollA} rollAngle={rollB} />
          )}
        </Animated.View>
      </Animated.View>
    </>
  );
}
