/**
 * The path maths of the pulled-down sky: the drifting clouds (and their parallax), the seabirds' crossing and wing beat,
 * and the comet's streak. All pure.
 */
import { SKY_METRICS } from '@/ui/theme';

import {
  BIRD_VIEW,
  CLOUDS,
  CLOUD_LOOP_MS,
  CLOUD_VIEW,
  COMET_DROP,
  COMET_FADED,
  COMET_VIEW,
  COMET_Y,
  FLAP_BEATS,
  FLOCK,
  FLOCK_TRAIL,
  FLOCK_Y,
  SCENE_BAND,
  WING_NEUTRAL,
  WING_SWING,
  birdX,
  birdY,
  cloudHeight,
  cloudSpeed,
  cloudX,
  cometAngle,
  cometDrop,
  cometEnvelope,
  cometHeadX,
  cometHeadY,
  cometTranslate,
  flockEnvelope,
  flockY,
  wingAngle,
} from '../components/pullMotion';
import { SCENES } from '../components/pullScene';

const SCREENS = [320, SKY_METRICS.referenceWidth, 430, 1024];
const CLOUD_SETS = [
  ['morning', CLOUDS.morning],
  ['midday', CLOUDS.midday],
  ['sunset', CLOUDS.sunset],
] as const;

describe('the clouds', () => {
  it.each(CLOUD_SETS)('of the %s fit inside the band of sky a refresh holds open, and are never fully opaque', (_name, clouds) => {
    for (const cloud of clouds) {
      expect(cloud.y).toBeGreaterThanOrEqual(0);
      expect(cloud.y + cloudHeight(cloud.width)).toBeLessThanOrEqual(SCENE_BAND);
      expect(cloud.peak).toBeGreaterThan(0);
      expect(cloud.peak).toBeLessThan(1);
      expect(Number.isInteger(cloud.laps)).toBe(true);
      expect(cloud.x).toBeGreaterThanOrEqual(0);
      expect(cloud.x).toBeLessThan(1);
    }
  });

  it('keep the drawing\'s proportions', () => {
    expect(cloudHeight(CLOUD_VIEW.width)).toBe(CLOUD_VIEW.height);
    expect(cloudHeight(60)).toBeCloseTo(28, 5);
  });

  it.each(CLOUD_SETS)('of the %s are in parallax: the farther, the smaller, the fainter and the slower', (_name, clouds) => {
    // Listed far to near.
    for (let index = 1; index < clouds.length; index++) {
      const far = clouds[index - 1];
      const near = clouds[index];
      expect(near.width).toBeGreaterThanOrEqual(far.width);
      expect(near.laps).toBeGreaterThanOrEqual(far.laps);
      expect(near.peak).toBeGreaterThanOrEqual(far.peak);
      expect(cloudSpeed(near, 393)).toBeGreaterThanOrEqual(cloudSpeed(far, 393));
    }
    expect(cloudSpeed(clouds[clouds.length - 1], 393)).toBeGreaterThan(cloudSpeed(clouds[0], 393));
  });

  it('drift slowly: a few points per second for the far ones, a dozen for the near ones', () => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) {
        expect(cloudSpeed(cloud, 393)).toBeGreaterThan(2);
        expect(cloudSpeed(cloud, 393)).toBeLessThan(20);
      }
    }
    expect(CLOUD_LOOP_MS).toBe(300_000);
  });

  it.each(SCREENS)('travel to the right at exactly the speed they say, on a %d pt wide screen', (screenWidth) => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) {
        // A small step of the clock, from a place well inside the lap, so no wrap comes between the two samples.
        const step = 0.0004;
        let found = false;
        for (let start = 0; start < 1 && !found; start += 0.013) {
          const before = cloudX(cloud, start, 0, screenWidth);
          const after = cloudX(cloud, start + step, 0, screenWidth);
          if (after > before) {
            expect((after - before) / ((step * CLOUD_LOOP_MS) / 1000)).toBeCloseTo(cloudSpeed(cloud, screenWidth), 3);
            found = true;
          }
        }
        expect(found).toBe(true);
      }
    }
  });

  it('enter fully off the left edge and leave fully off the right one', () => {
    for (const screenWidth of SCREENS) {
      for (const [, clouds] of CLOUD_SETS) {
        for (const cloud of clouds) {
          for (let drift = 0; drift <= 1; drift += 0.01) {
            const x = cloudX(cloud, drift, 0.37, screenWidth);
            expect(x).toBeGreaterThanOrEqual(-cloud.width - 1e-9);
            expect(x).toBeLessThanOrEqual(screenWidth + 1e-9);
          }
        }
      }
    }
  });

  it('join up at the end of the drift clock: a turn of it puts every cloud back where it began, with no jump', () => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) {
        for (const shift of [0, 0.25, 0.9]) {
          const start = cloudX(cloud, 0, shift, 393);
          const end = cloudX(cloud, 1, shift, 393);
          // Either the same place, or the same place one lap apart in the wrap (a few thousandths from the edge it left by).
          expect(Math.abs(start - end) < 1e-6 || Math.abs(Math.abs(start - end) - (393 + cloud.width)) < 1e-6).toBe(true);
        }
      }
    }
  });

  it('start somewhere else on every pull: the shift moves them along their laps', () => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) {
        expect(cloudX(cloud, 0, 0.4, 393)).not.toBeCloseTo(cloudX(cloud, 0, 0, 393), 3);
      }
    }
  });

  it('stand still when the clock does: Reduce Motion\'s place is drift 0 with no shift', () => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) expect(cloudX(cloud, 0, 0, 393)).toBeCloseTo(cloud.x * (393 + cloud.width) - cloud.width, 6);
    }
  });

  it.each(SCREENS)('stand mostly on a %d pt wide screen in that still place, so the Reduce Motion scene shows every cloud', (screenWidth) => {
    for (const [, clouds] of CLOUD_SETS) {
      for (const cloud of clouds) {
        const left = cloudX(cloud, 0, 0, screenWidth);
        const shown = Math.min(left + cloud.width, screenWidth) - Math.max(left, 0);
        expect(shown).toBeGreaterThanOrEqual(cloud.width / 2);
      }
    }
  });
});

describe('the seabirds', () => {
  it('are a flock of three to five in each scene that has one, taken from the first of the flock', () => {
    expect(FLOCK.length).toBeGreaterThanOrEqual(5);
    for (const scene of [SCENES.morning, SCENES.sunset]) {
      expect(scene.birds).toBeGreaterThanOrEqual(3);
      expect(scene.birds).toBeLessThanOrEqual(5);
    }
    // The leader is the first: it is in front, and the rest trail behind it.
    expect(FLOCK[0]).toMatchObject({ dx: 0, dy: 0 });
    for (const bird of FLOCK.slice(1)) {
      expect(bird.dx).toBeLessThan(0);
      expect(Math.abs(bird.dx)).toBeLessThanOrEqual(FLOCK_TRAIL);
      expect(bird.scale).toBeLessThanOrEqual(1);
    }
    expect(new Set(FLOCK.map((bird) => bird.phase)).size).toBe(FLOCK.length);
  });

  it.each(SCREENS)('cross a %d pt wide screen once, from off one edge to off the other, both ways', (screenWidth) => {
    for (const direction of [1, -1] as const) {
      for (const bird of FLOCK) {
        const half = (BIRD_VIEW.width / 2) * bird.scale;
        const start = birdX(bird, 0, direction, screenWidth);
        const end = birdX(bird, 1, direction, screenWidth);
        if (direction === 1) {
          expect(start + half).toBeLessThan(0);
          expect(end - half).toBeGreaterThan(screenWidth);
        } else {
          expect(start - half).toBeGreaterThan(screenWidth);
          expect(end + half).toBeLessThan(0);
        }
      }
    }
  });

  it('fly steadily in one direction, the leader ahead of the rest', () => {
    for (const direction of [1, -1] as const) {
      let previous = birdX(FLOCK[0], 0, direction, 393);
      for (let progress = 0.05; progress <= 1; progress += 0.05) {
        const x = birdX(FLOCK[0], progress, direction, 393);
        expect((x - previous) * direction).toBeGreaterThan(0);
        previous = x;
      }
      for (const bird of FLOCK.slice(1)) {
        expect((birdX(FLOCK[0], 0.5, direction, 393) - birdX(bird, 0.5, direction, 393)) * direction).toBeGreaterThan(0);
      }
    }
  });

  it('stay in the band of sky a refresh holds open, wings and swell included, whatever height the pull rolled', () => {
    expect(FLOCK_Y.min).toBeLessThan(FLOCK_Y.max);
    // How far a beating wing reaches above or below the body, at most.
    const reach = (BIRD_VIEW.width / 2) * Math.sin(((WING_NEUTRAL + WING_SWING) * Math.PI) / 180);
    for (const roll of [0, 0.5, 1]) {
      for (const bird of FLOCK) {
        for (let progress = 0; progress <= 1; progress += 0.01) {
          const y = birdY(bird, progress, flockY(roll));
          expect(y - reach * bird.scale).toBeGreaterThanOrEqual(0);
          expect(y + reach * bird.scale).toBeLessThanOrEqual(SCENE_BAND);
        }
      }
    }
  });

  it('roll a different height on every pull, within a few points', () => {
    expect(flockY(0)).toBe(FLOCK_Y.min);
    expect(flockY(1)).toBe(FLOCK_Y.max);
    expect(flockY(0.5)).toBeGreaterThan(flockY(0.1));
  });

  it('beat their wings steadily: the same number of beats over the crossing for every bird, swinging up and down about the neutral line', () => {
    for (const bird of FLOCK) {
      let beats = 0;
      let high = wingAngle(bird, 0) > WING_NEUTRAL;
      let max = -Infinity;
      let min = Infinity;
      for (let step = 0; step <= 2000; step++) {
        const angle = wingAngle(bird, step / 2000);
        max = Math.max(max, angle);
        min = Math.min(min, angle);
        const now = angle > WING_NEUTRAL;
        if (now && !high) beats += 1;
        high = now;
      }
      expect(max).toBeCloseTo(WING_NEUTRAL + WING_SWING, 1);
      expect(min).toBeCloseTo(WING_NEUTRAL - WING_SWING, 1);
      // A beat is one rise through the neutral line; the one at the very start (if it rises there) is not counted.
      expect(Math.abs(beats - FLAP_BEATS)).toBeLessThanOrEqual(1);
    }
  });

  it('beat out of step, so the flock does not flap as one', () => {
    expect(wingAngle(FLOCK[0], 0.3)).not.toBeCloseTo(wingAngle(FLOCK[1], 0.3), 1);
  });

  it('are out of sight before and after the crossing and in full view across the middle of it, with a soft start and end', () => {
    expect(flockEnvelope(0)).toBe(0);
    expect(flockEnvelope(1)).toBe(0);
    expect(flockEnvelope(0.5)).toBe(1);
    expect(flockEnvelope(0.05)).toBeGreaterThan(0);
    expect(flockEnvelope(0.05)).toBeLessThan(1);
    expect(flockEnvelope(0.95)).toBeGreaterThan(0);
    expect(flockEnvelope(0.95)).toBeLessThan(1);
  });
});

describe('the comet', () => {
  const ROLLS = [0, 0.5, 1];

  it.each(SCREENS)('streaks diagonally across a %d pt wide screen, head first, down and to the left', (screenWidth) => {
    for (const rollY of ROLLS) {
      for (const rollAngle of ROLLS) {
        let previousX = Infinity;
        let previousY = -Infinity;
        for (let progress = 0; progress <= 1.0001; progress += 0.05) {
          const x = cometHeadX(progress, screenWidth);
          const y = cometHeadY(rollY, rollAngle, progress);
          expect(x).toBeLessThan(previousX);
          expect(y).toBeGreaterThan(previousY);
          previousX = x;
          previousY = y;
        }
        // It comes in from beyond the right edge and is well across the screen at the end.
        expect(cometHeadX(0, screenWidth)).toBeGreaterThan(screenWidth);
        expect(cometHeadX(1, screenWidth)).toBeLessThan(screenWidth * 0.4);
        expect(cometAngle(rollY, rollAngle, screenWidth)).toBeGreaterThan(0);
      }
    }
  });

  it.each(SCREENS)('follows the slope it says on a %d pt wide screen: a drop of tan(angle) for every point it goes left', (screenWidth) => {
    for (const rollY of [0, 0.6, 1]) {
      for (const rollAngle of [0, 0.3, 1]) {
        const dx = cometHeadX(0.2, screenWidth) - cometHeadX(0.8, screenWidth);
        const dy = cometHeadY(rollY, rollAngle, 0.8) - cometHeadY(rollY, rollAngle, 0.2);
        expect(dy / dx).toBeCloseTo(Math.tan((cometAngle(rollY, rollAngle, screenWidth) * Math.PI) / 180), 6);
      }
    }
  });

  it('is a little different on every pull: the two rolls move its height and its slope, within their ranges', () => {
    expect(cometHeadY(0, 0.5, 0)).toBe(COMET_Y.min);
    expect(cometHeadY(1, 0.5, 0)).toBe(COMET_Y.max);
    expect(COMET_Y.max - COMET_Y.min).toBeGreaterThanOrEqual(10);
    expect(COMET_DROP.min).toBeGreaterThan(0);
    expect(COMET_DROP.max).toBeLessThanOrEqual(1);
    // The slope roll moves the drop, and so the slope, on every height.
    for (const rollY of ROLLS) {
      expect(cometDrop(rollY, 1)).toBeGreaterThan(cometDrop(rollY, 0) * 2);
      expect(cometAngle(rollY, 1, 393) - cometAngle(rollY, 0, 393)).toBeGreaterThanOrEqual(3);
    }
    // A phone sees a clear diagonal, never steep.
    for (const rollY of ROLLS) {
      for (const rollAngle of ROLLS) {
        expect(cometAngle(rollY, rollAngle, 393)).toBeGreaterThanOrEqual(3);
        expect(cometAngle(rollY, rollAngle, 393)).toBeLessThan(20);
      }
    }
  });

  it('has faded to a quarter of its brightness by COMET_FADED, and stays faded after it', () => {
    for (let progress = COMET_FADED; progress <= 1.0001; progress += 0.01) {
      expect(cometEnvelope(progress)).toBeLessThanOrEqual(0.25);
    }
  });

  it.each(SCREENS)('enters in the top of the sky and its head stays in the band a refresh holds open while it is bright, on a %d pt wide screen', (screenWidth) => {
    for (const rollY of ROLLS) {
      for (const rollAngle of ROLLS) {
        expect(cometHeadY(rollY, rollAngle, 0)).toBeLessThanOrEqual(SCENE_BAND / 2);
        for (let progress = 0; progress <= 1.0001; progress += 0.005) {
          if (cometEnvelope(progress) > 0.25) {
            expect(cometHeadY(rollY, rollAngle, progress)).toBeLessThanOrEqual(SCENE_BAND);
            // And it is on the screen, not past its left edge, while it is bright.
            expect(cometHeadX(progress, screenWidth)).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('puts the head exactly where it is asked, whatever the slope: the view turns about its middle and the head is offset from it', () => {
    for (const angle of [0, 8, 12.5, 17]) {
      const headX = 250;
      const headY = 31;
      const place = cometTranslate(headX, headY, angle);
      // The middle of the view, and the head found again from it by turning its offset the way the view is turned.
      const middleX = place.x + COMET_VIEW.width / 2;
      const middleY = place.y + COMET_VIEW.height / 2;
      const radians = (angle * Math.PI) / 180;
      const arm = COMET_VIEW.width / 2 - COMET_VIEW.headX;
      expect(middleX - arm * Math.cos(radians)).toBeCloseTo(headX, 6);
      expect(middleY + arm * Math.sin(radians)).toBeCloseTo(headY, 6);
    }
  });

  it('trails its tail up and to the right behind it, along its way: the tail end is behind the head', () => {
    const place = cometTranslate(200, 30, 12);
    const radians = (12 * Math.PI) / 180;
    const arm = COMET_VIEW.width / 2 - COMET_VIEW.headX;
    // The far end of the tail is a whole view away from the head along the tail's direction.
    const tailX = place.x + COMET_VIEW.width / 2 + (COMET_VIEW.width / 2) * Math.cos(radians);
    const tailY = place.y + COMET_VIEW.height / 2 - (COMET_VIEW.width / 2) * Math.sin(radians);
    expect(tailX).toBeGreaterThan(200);
    expect(tailY).toBeLessThan(30);
    expect(arm).toBeGreaterThan(0);
  });

  it('flares in, fades out and is out of sight before and after the streak', () => {
    expect(cometEnvelope(0)).toBe(0);
    expect(cometEnvelope(1)).toBe(0);
    expect(cometEnvelope(0.12)).toBeCloseTo(1, 5);
    expect(cometEnvelope(0.4)).toBe(1);
    let previous = 1;
    for (let progress = 0.68; progress <= 1; progress += 0.02) {
      const value = cometEnvelope(progress);
      expect(value).toBeLessThanOrEqual(previous + 1e-9);
      previous = value;
    }
  });
});
