/**
 * Shapes and words of the head-of-department screens that the HR side does not have: the birthdays.
 *
 * `GET /hod/employees/birthdays` answers a list of `{id, name, staff_id, position, avatar_url, day, month, in_days,
 * turning_age}` (`employee_hod.md`). There are no display strings: the app writes the date from `day` and `month`, and the
 * age from `turning_age`, which is null when the stored birth year cannot be read. The people of the list and the detail use
 * the HR schemas (`parseEmployeeList`, `parseEmployeeDetail`), because the server answers the same shapes.
 */
import { z } from 'zod';

import { monthName } from '@/lib/format';

const text = z.string().nullable().catch(null);

export const birthdaySchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().catch(''),
  staff_id: z.string().catch(''),
  position: text,
  avatar_url: text,
  day: z.coerce.number().int().min(1).max(31),
  month: z.coerce.number().int().min(1).max(12),
  in_days: z.coerce.number().int().min(0),
  turning_age: z.coerce.number().int().min(0).nullable().catch(null),
});
export type Birthday = z.infer<typeof birthdaySchema>;

/**
 * The birthdays from the server, soonest first (then by name). An item that cannot be read (no id, no date) is left out
 * instead of failing the whole page. The server sorts too; sorting here keeps the screen right if that ever changes.
 */
export function parseBirthdays(raw: unknown): Birthday[] {
  if (!Array.isArray(raw)) return [];
  const items: Birthday[] = [];
  for (const entry of raw) {
    const parsed = birthdaySchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items.sort((a, b) => a.in_days - b.in_days || a.name.localeCompare(b.name));
}

/** "today", "tomorrow", "in 5 days". */
export function daysLeftText(inDays: number): string {
  if (inDays <= 0) return 'today';
  if (inDays === 1) return 'tomorrow';
  return `in ${inDays} days`;
}

/** "12 December · in 5 days". */
export function birthdayDateText(birthday: Pick<Birthday, 'day' | 'month' | 'in_days'>): string {
  return `${birthday.day} ${monthName(birthday.month)} · ${daysLeftText(birthday.in_days)}`;
}

/** "turns 31", or null when the age is not known. */
export function turnsText(birthday: Pick<Birthday, 'turning_age'>): string | null {
  return birthday.turning_age === null ? null : `turns ${birthday.turning_age}`;
}

/** "Position · turns 31", whichever of the two there is; an empty text when there is neither. */
export function birthdayDetailText(birthday: Pick<Birthday, 'position' | 'turning_age'>): string {
  return [birthday.position?.trim(), turnsText(birthday)].filter((part): part is string => !!part).join(' · ');
}

export const BIRTHDAYS_EMPTY_TITLE = 'No birthdays this month or next';
export const BIRTHDAYS_EMPTY_MESSAGE = 'Birthdays of people in your department will appear here.';
