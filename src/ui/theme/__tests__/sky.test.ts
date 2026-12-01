/** The Home sky: which of the three skies is showing (Maldives time, UTC+5) and what each one looks like. */
import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { colorsFor } from '../color';
import { compositeOver, parseColor, relativeLuminance, toHex } from '../contrast';
import { DARK_WASH_ALPHAS, SKY_METRICS, SKY_NAMES, msUntilNextSkyChange, skyFor, skyPalettes, sunPosition, type SkyName } from '../sky';
import { useSkyName } from '../useSkyName';

/** [UTC instant, Maldives clock (UTC+5), expected sky]. */
const TABLE: [string, string, SkyName][] = [
  ['2026-11-22T19:00:00Z', '00:00', 'evening'],
  ['2026-11-22T22:30:00Z', '03:30', 'evening'],
  ['2026-11-22T00:29:00Z', '05:29', 'evening'],
  ['2026-11-22T00:29:59.999Z', '05:29:59', 'evening'],
  ['2026-11-22T00:30:00Z', '05:30', 'morning'],
  ['2026-11-22T03:00:00Z', '08:00', 'morning'],
  ['2026-11-22T05:59:59.999Z', '10:59:59', 'morning'],
  ['2026-11-22T06:00:00Z', '11:00', 'midday'],
  ['2026-11-22T09:00:00Z', '14:00', 'midday'],
  ['2026-11-22T11:59:59.999Z', '16:59:59', 'midday'],
  ['2026-11-22T12:00:00Z', '17:00', 'evening'],
  ['2026-11-22T14:00:00Z', '19:00', 'evening'],
  ['2026-11-22T18:59:00Z', '23:59', 'evening'],
  ['2026-12-31T19:30:00Z', '00:30 on 1 Jan', 'evening'],
  ['2026-12-31T00:30:00Z', '05:30 on 31 Dec', 'morning'],
];

/**
 * Simulates a phone whose clock is set to another time zone by shifting every local-time getter of Date. A sky
 * that read the local clock would change its answer; one that works from the instant does not.
 */
function withPhoneZone<T>(offsetMinutes: number, run: () => T): T {
  const proto = Date.prototype;
  const originals = {
    getHours: proto.getHours,
    getMinutes: proto.getMinutes,
    getTimezoneOffset: proto.getTimezoneOffset,
  };
  const shifted = (date: Date) => new Date(date.getTime() + offsetMinutes * 60_000);
  proto.getHours = function (this: Date) {
    return shifted(this).getUTCHours();
  };
  proto.getMinutes = function (this: Date) {
    return shifted(this).getUTCMinutes();
  };
  proto.getTimezoneOffset = () => -offsetMinutes;
  try {
    return run();
  } finally {
    Object.assign(proto, originals);
  }
}

describe('skyFor', () => {
  it.each(TABLE)('%s (Maldives %s) is %s', (instant, _clock, expected) => {
    expect(skyFor(new Date(instant))).toBe(expected);
  });

  it.each([
    ['New York (UTC-5)', -300],
    ['Auckland (UTC+13)', 780],
    ['Kathmandu (UTC+5:45)', 345],
    ['Maldives itself (UTC+5)', 300],
    ['Honolulu (UTC-10)', -600],
  ])('gives the same answers on a phone set to %s', (_zone, offsetMinutes) => {
    withPhoneZone(offsetMinutes, () => {
      for (const [instant, , expected] of TABLE) expect([instant, skyFor(new Date(instant))]).toEqual([instant, expected]);
    });
  });

  it('every minute of a day lands in the right sky', () => {
    const start = Date.UTC(2026, 10, 22, 0, 0, 0) - 5 * 3_600_000; // 00:00 in the Maldives
    for (let minute = 0; minute < 1440; minute++) {
      const expected: SkyName = minute >= 330 && minute < 660 ? 'morning' : minute >= 660 && minute < 1020 ? 'midday' : 'evening';
      expect([minute, skyFor(new Date(start + minute * 60_000))]).toEqual([minute, expected]);
    }
  });

  it('answers midday for a date that is not a date, rather than throwing', () => {
    expect(skyFor(new Date(Number.NaN))).toBe('midday');
  });

  it('lists the three skies in day order', () => {
    expect([...SKY_NAMES]).toEqual(['morning', 'midday', 'evening']);
  });
});

describe('msUntilNextSkyChange', () => {
  const at = (hh: number, mm: number, ss = 0) => new Date(Date.UTC(2026, 10, 22, hh - 5, mm, ss));

  it('counts down to the next boundary: 05:30, 11:00 or 17:00 Maldives time', () => {
    expect(msUntilNextSkyChange(at(5, 29))).toBe(60_000);
    expect(msUntilNextSkyChange(at(5, 30))).toBe(5.5 * 3_600_000);
    expect(msUntilNextSkyChange(at(10, 59, 30))).toBe(30_000);
    expect(msUntilNextSkyChange(at(12, 0))).toBe(5 * 3_600_000);
    expect(msUntilNextSkyChange(at(16, 59, 59))).toBe(1_000);
    expect(msUntilNextSkyChange(at(17, 0))).toBe(12.5 * 3_600_000);
    expect(msUntilNextSkyChange(at(23, 0))).toBe(6.5 * 3_600_000);
    expect(msUntilNextSkyChange(at(2, 0))).toBe(3.5 * 3_600_000);
  });

  it('is always positive and lands on a boundary', () => {
    for (let minute = 0; minute < 1440; minute += 7) {
      const now = new Date(Date.UTC(2026, 10, 22, -5, minute, 13));
      const wait = msUntilNextSkyChange(now);
      expect(wait).toBeGreaterThan(0);
      expect(skyFor(new Date(now.getTime() + wait))).not.toBe(skyFor(now));
      expect(skyFor(new Date(now.getTime() + wait - 1))).toBe(skyFor(now));
    }
  });
});

describe('sky palettes', () => {
  const light = skyPalettes(colorsFor('light'), 'light');
  const dark = skyPalettes(colorsFor('dark'), 'dark');

  it('holds the mockup gradients, stop for stop', () => {
    expect(light.morning.sky.colors).toEqual(['#F6B9CF', '#F7AE90', '#FAD0B3']);
    expect(light.midday.sky.colors).toEqual(['#78C6EE', '#A0DBF8', '#DCF1FB']);
    expect(light.evening.sky.colors).toEqual(['#2B2858', '#554585', '#7A599A', '#B47DB0']);
    expect(light.morning.sea.colors.slice(0, 2)).toEqual(['#86CFCF', '#B6E0DA']);
    expect(light.midday.sea.colors.slice(0, 2)).toEqual(['#22B8AE', '#86DAD2']);
    expect(light.evening.sea.colors.slice(0, 2)).toEqual(['#5E4C88', '#A486B4']);
    expect(light.morning.signIn.colors).toEqual(['#F6B9CF', '#FBD3C0', '#FDF1EA', '#FFFFFF']);
    expect(light.midday.signIn.colors).toEqual(['#A0DBF8', '#CDEBFA', '#EEF8FD', '#FFFFFF']);
    expect(light.evening.signIn.colors).toEqual(['#C9BDE6', '#E6D3EA', '#F7EEF5', '#FFFFFF']);
  });

  it('places the stops where the mockup does (160 and 240 px of a 262 px sky, 34-36 of an 82 px sea)', () => {
    expect(SKY_METRICS).toMatchObject({ skyHeight: 262, seaHeight: 82, totalHeight: 344, greetingTop: 104, sunSize: 52 });
    expect(light.morning.sky.locations[1]).toBeCloseTo(160 / 262, 5);
    expect(light.evening.sky.locations[2]).toBeCloseTo(240 / 262, 5);
    expect(light.midday.sea.locations[1]).toBeCloseTo(36 / 82, 5);
    expect(light.morning.sea.locations[1]).toBeCloseTo(34 / 82, 5);
    for (const phase of SKY_NAMES) {
      for (const gradient of [light[phase].sky, light[phase].sea, light[phase].signIn, dark[phase].signIn]) {
        expect(gradient.colors).toHaveLength(gradient.locations.length);
        expect(gradient.locations[0]).toBe(0);
        expect(gradient.locations[gradient.locations.length - 1]).toBe(1);
      }
    }
  });

  it('fades the sea band into the screen background of the current scheme', () => {
    for (const phase of SKY_NAMES) {
      expect(light[phase].sea.colors[2]).toBe(colorsFor('light').bg);
      expect(dark[phase].sea.colors[2]).toBe(colorsFor('dark').bg);
    }
  });

  it('ends the sign-in wash in the card of the current scheme', () => {
    for (const phase of SKY_NAMES) {
      expect(light[phase].signIn.colors[3]).toBe(colorsFor('light').card);
      expect(dark[phase].signIn.colors[3]).toBe(colorsFor('dark').card);
    }
  });

  it('dims the sign-in wash in dark: each light stop at 18, 10 and 4 % over the dark card, every stop opaque', () => {
    const card = parseColor(colorsFor('dark').card);
    expect([...DARK_WASH_ALPHAS]).toEqual([0.18, 0.1, 0.04]);
    for (const phase of SKY_NAMES) {
      const { colors, locations } = dark[phase].signIn;
      expect(locations).toEqual(light[phase].signIn.locations);
      for (let i = 0; i < 3; i++) {
        expect(colors[i]).toMatch(/^#[0-9A-F]{6}$/);
        expect(colors[i]).toBe(toHex(compositeOver({ ...parseColor(light[phase].signIn.colors[i]), a: DARK_WASH_ALPHAS[i] }, card)));
        // A dark surface, nothing like the light pastel.
        expect(relativeLuminance(parseColor(colors[i]))).toBeLessThan(0.08);
      }
    }
    expect(dark.morning.signIn.colors).toEqual(['#3D3C45', '#2B3336', '#1D292F', '#142127']);
  });

  it('has the sun, the glow, the villas and the stars for each sky', () => {
    expect(light.morning.sun).toMatchObject({ fill: '#FFE9C9', distance: 0.12 });
    expect(light.midday.sun).toMatchObject({ fill: '#FFFBEA', distance: 0.5 });
    expect(light.evening.sun).toMatchObject({ fill: '#FFC59E', distance: 0.89 });
    expect(light.morning.ink).toBe('#0B3B4A');
    expect(light.midday.ink).toBe('#0B3B4A');
    expect(light.evening.ink).toBe('#FFFFFF');
    expect(light.morning.stars).toBe(0);
    expect(light.midday.stars).toBe(0);
    expect(light.evening.stars).toBe(0.85);
    expect(light.morning.glow.x).toBe(272);
    expect(light.midday.glow.x).toBe(327);
    expect(light.evening.glow.x).toBe(358);
    expect(light.evening.villas).toBe('rgba(24,20,58,0.62)');
    expect(light.morning.villas).toBe('rgba(11,59,74,0.34)');
  });

  it('puts the sun on the arc: low on the right of the morning, high at noon, low at dusk', () => {
    const [morning, midday, evening] = SKY_NAMES.map((phase) => sunPosition(light[phase].sun.distance));
    expect(midday.y).toBeLessThan(morning.y);
    expect(midday.y).toBeLessThan(evening.y);
    expect(morning.x).toBeLessThan(midday.x);
    expect(midday.x).toBeLessThan(evening.x);
    expect(sunPosition(0)).toEqual({ x: 262, y: 300 });
    expect(sunPosition(1).x).toBeCloseTo(356, 3);
    expect(sunPosition(1).y).toBeCloseTo(300, 3);
  });
});

describe('useSkyName', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('follows the phone clock and moves on by itself at each boundary', async () => {
    jest.setSystemTime(new Date('2026-11-22T00:29:30Z')); // 05:29:30 in the Maldives
    const { result } = await renderHook(() => useSkyName());
    expect(result.current).toBe('evening');

    await act(async () => {
      jest.advanceTimersByTime(31_000); // 05:30:01
    });
    expect(result.current).toBe('morning');

    await act(async () => {
      jest.advanceTimersByTime(5.5 * 3_600_000); // 11:00:01
    });
    expect(result.current).toBe('midday');

    await act(async () => {
      jest.advanceTimersByTime(6 * 3_600_000); // 17:00:01
    });
    expect(result.current).toBe('evening');
  });

  it('checks again when the app comes back to the foreground (timers sleep while it is away)', async () => {
    jest.setSystemTime(new Date('2026-11-22T03:00:00Z')); // 08:00
    let onChange: ((state: string) => void) | undefined;
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, handler: (state: string) => void) => {
      onChange = handler;
      return { remove };
    }) as unknown as typeof AppState.addEventListener);

    const { result, unmount } = await renderHook(() => useSkyName());
    expect(result.current).toBe('morning');

    jest.setSystemTime(new Date('2026-11-22T09:00:00Z')); // 14:00, no timer fired
    await act(async () => {
      onChange?.('active');
    });
    expect(result.current).toBe('midday');

    await unmount();
    expect(remove).toHaveBeenCalled();
    // The preset's AppState is already a mock, so put its default behaviour back instead of mockRestore().
    spy.mockImplementation((() => ({ remove: jest.fn() })) as unknown as typeof AppState.addEventListener);
  });

  it('clears its timer on unmount', async () => {
    jest.setSystemTime(new Date('2026-11-22T03:00:00Z'));
    const setSpy = jest.spyOn(globalThis, 'setTimeout');
    const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await renderHook(() => useSkyName());

    // 08:00 Maldives time: the next change is 11:00, three hours (plus the 50 ms slack) away.
    const index = setSpy.mock.calls.findIndex(([, delay]) => delay === 3 * 3_600_000 + 50);
    expect(index).toBeGreaterThanOrEqual(0);
    const timer = setSpy.mock.results[index].value;

    await unmount();
    expect(clearSpy).toHaveBeenCalledWith(timer);
    setSpy.mockRestore();
    clearSpy.mockRestore();
  });
});
