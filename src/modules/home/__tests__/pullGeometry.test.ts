/**
 * The pure numbers of the pull-to-refresh sky: the pull, the reveal, how the scene rises into the open sky, and the stars.
 * The scene's choice and colours are in pullScene.test.ts, the paths of the clouds, birds and comet in pullMotion.test.ts.
 */
import { SKY_METRICS } from '@/ui/theme';

import {
  PULL_ART_HEIGHT,
  PULL_FILL_HEIGHT,
  PULL_PASS,
  PULL_REVEAL,
  PULL_STARS,
  SCENE_RISE,
  pullOf,
  pullStarPeak,
  revealOf,
  sceneLowerOf,
  smoothstep,
  twinkleOf,
} from '../components/pullGeometry';

describe('the pull', () => {
  it('is how far the page is pulled down, and nothing at rest or while scrolled', () => {
    expect(pullOf(0)).toBe(0);
    expect(pullOf(-60)).toBe(60);
    expect(pullOf(120)).toBe(0);
  });

  it('opens the sky softly: nothing at rest, all of it at the reveal distance, held beyond', () => {
    expect(revealOf(0)).toBe(0);
    expect(revealOf(PULL_REVEAL / 2)).toBeCloseTo(0.5, 5);
    expect(revealOf(PULL_REVEAL)).toBe(1);
    expect(revealOf(PULL_REVEAL * 4)).toBe(1);
    expect(revealOf(-30)).toBe(0);
  });

  it('is monotonic and smooth at both ends', () => {
    let previous = -1;
    for (let pull = 0; pull <= 200; pull += 2) {
      const value = revealOf(pull);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
    expect(smoothstep(0.02)).toBeLessThan(0.02);
    expect(smoothstep(0.98)).toBeGreaterThan(0.98);
  });

  it('sets the flock or the comet off once the sky is more than half open, before the reveal is complete', () => {
    expect(PULL_PASS).toBeLessThan(PULL_REVEAL);
    expect(revealOf(PULL_PASS)).toBeGreaterThan(0.5);
  });
});

describe('the scene rising into the sky', () => {
  it('stands lower by SCENE_RISE at rest and is in its place when the sky is open', () => {
    expect(sceneLowerOf(0)).toBe(SCENE_RISE);
    expect(sceneLowerOf(1)).toBe(0);
    expect(sceneLowerOf(0.5)).toBeCloseTo(SCENE_RISE / 2, 5);
  });

  it('only ever rises as the pull deepens', () => {
    let previous = Infinity;
    for (let pull = 0; pull <= 120; pull += 4) {
      const lower = sceneLowerOf(revealOf(pull));
      expect(lower).toBeLessThanOrEqual(previous + 1e-9);
      previous = lower;
    }
  });
});

describe('the stars', () => {
  it('all stand inside the art layer and the width of the screen', () => {
    for (const star of PULL_STARS) {
      expect(star.x).toBeGreaterThanOrEqual(0);
      expect(star.x).toBeLessThanOrEqual(1);
      expect(star.y).toBeGreaterThanOrEqual(0);
      expect(star.y + star.size).toBeLessThanOrEqual(PULL_ART_HEIGHT);
    }
  });

  it('keep the art layer under the hero, so it can never show below it', () => {
    expect(PULL_ART_HEIGHT).toBeLessThan(SKY_METRICS.totalHeight);
  });

  it('are all in different places and most of them are in the first 90 pt, where a refresh holds the sky open', () => {
    expect(new Set(PULL_STARS.map((star) => `${star.x}-${star.y}`)).size).toBe(PULL_STARS.length);
    expect(PULL_STARS.filter((star) => star.y <= 90).length).toBeGreaterThanOrEqual(Math.floor(PULL_STARS.length * 0.75));
  });

  it('take one to three turns of the clock, so the loop joins up without a jump', () => {
    for (const star of PULL_STARS) {
      expect([1, 2, 3]).toContain(star.rate);
      expect(twinkleOf(0, star.rate, star.phase)).toBeCloseTo(twinkleOf(1, star.rate, star.phase), 9);
    }
  });

  it('swing between dark and full', () => {
    for (let clock = 0; clock <= 1; clock += 0.05) {
      const value = twinkleOf(clock, 2, 0.3);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    expect(twinkleOf(0, 1, 0)).toBeCloseTo(0, 9);
    expect(twinkleOf(0.5, 1, 0)).toBeCloseTo(1, 9);
  });

  it('are dimmer for every third star, as in the hero', () => {
    expect(pullStarPeak(0, 0.8)).toBe(0.8);
    expect(pullStarPeak(1, 0.8)).toBe(0.8);
    expect(pullStarPeak(2, 0.8)).toBe(0.4);
  });
});

describe('the fill', () => {
  it('is taller than the tallest iPad screen, so no pull can open a gap it does not cover', () => {
    expect(PULL_FILL_HEIGHT).toBeGreaterThanOrEqual(1366);
  });
});
