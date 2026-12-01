import { nowMvt } from './mvt';
import type { WheelTime } from './TimeWheel';

/** Keeps a time of day between an optional earliest and latest. */
export function clampTime(time: WheelTime, min?: WheelTime | null, max?: WheelTime | null): WheelTime {
  const at = (t: WheelTime) => t.hh * 60 + t.mm;
  if (min && at(time) < at(min)) return { hh: min.hh, mm: min.mm };
  if (max && at(time) > at(max)) return { hh: max.hh, mm: max.mm };
  return time;
}

/** The time of day in Maldives right now, with the minute taken down to the nearest step. */
export function currentTime(minuteStep = 5): WheelTime {
  const now = nowMvt();
  const step = Number.isInteger(minuteStep) && minuteStep >= 1 && minuteStep <= 30 ? minuteStep : 5;
  return { hh: now.hh, mm: Math.floor(now.mm / step) * step };
}
