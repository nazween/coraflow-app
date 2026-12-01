/** Space, radius, shadow and motion tokens: the numbers of plan section 10 and the mockup. */
import { colorsFor } from '../color';
import { bezier, duration, easing, resolveEasing } from '../motion';
import { radius } from '../radius';
import { SHADOW_TOKENS, shadowsFor } from '../shadow';
import { space } from '../space';

describe('space', () => {
  it('has the 4, 8, 12, 16, 20, 26 scale and the layout constants', () => {
    expect([space.xs, space.sm, space.md, space.lg, space.xl, space.xxl]).toEqual([4, 8, 12, 16, 20, 26]);
    expect(space.gutter).toBe(16);
    expect(space.rowMinHeight).toBe(58);
    expect(space.hit).toBe(44);
  });
});

describe('radius', () => {
  it('matches the mockup', () => {
    expect({ ...radius }).toEqual({
      card: 18,
      sheet: 40,
      tabbar: 33,
      bar: 36,
      btn: 27,
      btnSm: 22,
      seg: 14,
      segThumb: 11,
      field: 16,
      choice: 22,
      tile: 17,
      toast: 26,
    });
  });
});

describe('motion', () => {
  it('keeps the mockup curves', () => {
    expect({ ...bezier }).toEqual({
      ease: [0.22, 1, 0.36, 1],
      spring: [0.34, 1.56, 0.64, 1],
      springSoft: [0.34, 1.25, 0.64, 1],
      sheet: [0.32, 0.72, 0, 1],
      pinPop: [0.34, 1.9, 0.5, 1],
      shake: [0.36, 0.07, 0.19, 0.97],
    });
  });

  it('keeps the mockup durations in milliseconds', () => {
    expect({ ...duration }).toEqual({ press: 140, fade: 200, flip: 260, morph: 320, standard: 340, sheet: 360, countUp: 500, sky: 1200 });
  });

  it('builds a Reanimated easing for every curve, and each runs from 0 to 1', () => {
    expect(Object.keys(easing).sort()).toEqual(Object.keys(bezier).sort());
    for (const name of Object.keys(easing) as (keyof typeof easing)[]) {
      const fn = resolveEasing(easing[name]);
      expect([name, fn(0)]).toEqual([name, 0]);
      expect([name, fn(1)]).toEqual([name, 1]);
    }
  });

  it('the springs overshoot and the plain ease does not', () => {
    const peak = (name: keyof typeof easing) => {
      const fn = resolveEasing(easing[name]);
      let max = 0;
      for (let t = 0; t <= 1; t += 0.02) max = Math.max(max, fn(t));
      return max;
    };
    expect(peak('spring')).toBeGreaterThan(1.05);
    expect(peak('springSoft')).toBeGreaterThan(1.02);
    expect(peak('pinPop')).toBeGreaterThan(1.1);
    expect(peak('ease')).toBeLessThanOrEqual(1.0001);
  });
});

describe('shadow', () => {
  it('has the seven shadows in both schemes', () => {
    expect([...SHADOW_TOKENS]).toEqual(['card', 'glassBar', 'gbtn', 'sheet', 'toast', 'segThumb', 'knob']);
    for (const scheme of ['light', 'dark'] as const) {
      for (const os of ['ios', 'android'] as const) {
        expect(Object.keys(shadowsFor(scheme, os)).sort()).toEqual([...SHADOW_TOKENS].sort());
      }
    }
  });

  it('iOS gets shadow props: colour, offset, opacity and radius (CSS blur halved)', () => {
    const light = shadowsFor('light', 'ios');
    expect(light.glassBar).toEqual({
      shadowColor: colorsFor('light').lagoon,
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.16,
      shadowRadius: 15,
    });
    expect(light.sheet.shadowOffset).toEqual({ width: 0, height: -8 });
    expect(light.toast.shadowOpacity).toBe(0.35);
    expect(light.knob.shadowColor).toBe('#000000');
    for (const token of SHADOW_TOKENS) {
      expect(light[token]).not.toHaveProperty('elevation');
    }
  });

  it('Android gets an elevation (and the colour for API 28+), never iOS shadow offsets', () => {
    const light = shadowsFor('light', 'android');
    for (const token of SHADOW_TOKENS) {
      expect(typeof light[token].elevation).toBe('number');
      expect(light[token]).not.toHaveProperty('shadowOffset');
    }
    expect(light.sheet.elevation).toBeGreaterThan(light.card.elevation as number);
    expect(light.toast.elevation).toBeGreaterThan(light.gbtn.elevation as number);
  });

  it('dark shadows are black and stronger than light ones, because a pale shadow is invisible on a dark surface', () => {
    const light = shadowsFor('light', 'ios');
    const dark = shadowsFor('dark', 'ios');
    for (const token of SHADOW_TOKENS) {
      expect(dark[token].shadowColor).toBe('#000000');
      if (token !== 'card') expect(dark[token].shadowOpacity as number).toBeGreaterThan(light[token].shadowOpacity as number);
    }
  });

  it('defaults to the running platform', () => {
    expect(shadowsFor('light')).toEqual(shadowsFor('light', 'ios'));
  });
});
