import { SKY_METRICS, SUN_ARC, sunPosition } from '@/ui/theme';

import {
  ARC_DISTANCE,
  ARC_X,
  ARC_Y,
  GLINTS,
  STARS,
  SKY_BODY_OVERLAP,
  SUN_RADIUS,
  VILLA_SHAPES,
  VILLAS,
  erf,
  greetingFor,
  haloStops,
  maldivesDateLabel,
  starOpacity,
} from '../skyGeometry';

describe('erf', () => {
  it.each([
    [0, 0],
    [0.5, 0.5205],
    [1, 0.8427],
    [2, 0.9953],
    [3, 0.99998],
  ])('erf(%s) is %s', (x, expected) => {
    expect(erf(x)).toBeCloseTo(expected, 3);
    expect(erf(-x)).toBeCloseTo(-expected, 3);
  });
});

describe('haloStops', () => {
  it('reaches one blur radius past the grown disc, which is the disc plus the spread', () => {
    const halo = haloStops(30, 70);
    expect(SUN_RADIUS).toBe(26);
    expect(halo.radius).toBe(26 + 30 + 70);
  });

  it('starts at the centre, ends at the edge with nothing left, and only ever fades', () => {
    const { stops } = haloStops(30, 70, 8);
    expect(stops).toHaveLength(9);
    expect(stops[0].offset).toBe(0);
    expect(stops[8].offset).toBe(1);
    expect(stops[8].opacity).toBe(0);
    for (let i = 1; i < stops.length; i++) expect(stops[i].opacity).toBeLessThanOrEqual(stops[i - 1].opacity);
  });

  it('is half strength at the edge of the grown disc, as a Gaussian shadow is', () => {
    const halo = haloStops(24, 60, 100);
    const edge = (26 + 24) / halo.radius;
    const stop = halo.stops.find((candidate) => Math.abs(candidate.offset - edge) < 0.006);
    expect(stop?.opacity).toBeCloseTo(0.5, 1);
  });

  it('is nearly full strength well inside a tight blur and nearly gone well outside it', () => {
    const { stops } = haloStops(40, 10, 100);
    expect(stops[0].opacity).toBeGreaterThan(0.99);
    expect(stops[99].opacity).toBeLessThan(0.05);
  });
});

describe('the sun path tables', () => {
  it('sample the arc at 65 equal steps of its length, from its start to its end', () => {
    expect(ARC_DISTANCE).toHaveLength(65);
    expect(ARC_X).toHaveLength(65);
    expect(ARC_Y).toHaveLength(65);
    expect(ARC_DISTANCE[0]).toBe(0);
    expect(ARC_DISTANCE[64]).toBe(1);
    expect([ARC_X[0], ARC_Y[0]]).toEqual([SUN_ARC.start.x, SUN_ARC.start.y]);
    expect([ARC_X[64], ARC_Y[64]]).toEqual([SUN_ARC.end.x, SUN_ARC.end.y]);
  });

  it('agree with sunPosition at the samples', () => {
    for (const index of [8, 32, 57]) {
      const point = sunPosition(ARC_DISTANCE[index]);
      expect(ARC_X[index]).toBeCloseTo(point.x, 6);
      expect(ARC_Y[index]).toBeCloseTo(point.y, 6);
    }
  });
});

describe('stars, glints and villas', () => {
  it('has the mockup\'s eleven stars, all inside the 262 pt sky and the 393 pt width', () => {
    expect(STARS).toHaveLength(11);
    for (const star of STARS) {
      expect(star.x).toBeGreaterThan(0);
      expect(star.x).toBeLessThan(SKY_METRICS.referenceWidth);
      expect(star.y).toBeLessThan(SKY_METRICS.skyHeight);
    }
  });

  it('draws every third star at half the opacity (nth-child(3n), counted from one)', () => {
    const opacities = STARS.map((_, index) => starOpacity(index, 0.85));
    expect(opacities.filter((value) => value === 0.85)).toHaveLength(8);
    expect(opacities.filter((value) => value === 0.425)).toHaveLength(3);
    expect([opacities[2], opacities[5], opacities[8]]).toEqual([0.425, 0.425, 0.425]);
    expect(starOpacity(0, 0)).toBe(0);
  });

  it('has four glints whose phases come from the CSS delays of 0, -2, -3.5 and -1.2 s in a 5.5 s loop', () => {
    expect(GLINTS.map((glint) => glint.x)).toEqual([44, 124, 206, 330]);
    expect(GLINTS.map((glint) => Number(glint.phase.toFixed(3)))).toEqual([0, 0.364, 0.636, 0.218]);
  });

  it('draws five villas with two stilts each, inside the 150 x 22 drawing', () => {
    expect(VILLA_SHAPES.roofs).toHaveLength(5);
    expect(VILLA_SHAPES.bodies).toHaveLength(5);
    for (const { body, stilts } of VILLA_SHAPES.bodies) {
      expect(stilts).toHaveLength(2);
      expect(body.x + body.width).toBeLessThanOrEqual(VILLAS.width);
      for (const stilt of stilts) expect(stilt.y + stilt.height).toBeLessThanOrEqual(VILLAS.height);
    }
  });
});

describe('the overlap under the sky', () => {
  it('is the 22 pt by which the first card starts inside the sea band', () => {
    expect(SKY_BODY_OVERLAP).toBe(22);
    // 262 pt of greeting and 60 pt of padding, in a 344 pt sky.
    expect(SKY_METRICS.skyHeight + 60 + SKY_BODY_OVERLAP).toBe(SKY_METRICS.totalHeight);
  });
});

describe('words and dates', () => {
  it('greets by the sky that is showing', () => {
    expect(greetingFor('morning')).toBe('Good morning');
    expect(greetingFor('midday')).toBe('Good afternoon');
    expect(greetingFor('evening')).toBe('Good evening');
  });

  it('writes the date in Maldives time, whatever the phone thinks', () => {
    expect(maldivesDateLabel(new Date('2026-11-22T00:00:00Z'))).toBe('Sunday, 22 November');
    expect(maldivesDateLabel(new Date('2026-11-22T10:00:00+05:00'))).toBe('Sunday, 22 November');
    // 19:30 UTC is 00:30 the next day in Malé.
    expect(maldivesDateLabel(new Date('2026-11-22T19:30:00Z'))).toBe('Monday, 23 November');
    expect(maldivesDateLabel(new Date('2026-12-31T19:30:00Z'))).toBe('Friday, 1 January');
    expect(maldivesDateLabel(new Date('not a date'))).toBe('');
  });
});
