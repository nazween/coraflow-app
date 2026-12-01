/**
 * Who a staff ID belongs to, as the staff WiFi codes list said it. The code screen `/m/wifi/admin/user/[staffId]` takes only the
 * staff ID from its route: GET /wifi/admin/users/{staffId} answers no name, and a name or department in the link's query could be
 * anyone's (a link could put one person's name over another person's code and its Reset). So a row of the list remembers its
 * person here, in memory only, before it opens the screen, and the screen titles itself from this map. A screen opened from a
 * link or a push for a staff ID the list has not shown is plain "WiFi code".
 *
 * Holds names and departments only, never a code. Kept small, never persisted, and emptied by every wipe (sign-out, 401, End shift).
 */
import { registerWipeHook } from '@/lib/storage';

export interface KnownPerson {
  name: string;
  department: string | null;
}

/** How many people the map keeps; the oldest is dropped first. */
const MAX_PEOPLE = 50;

const people = new Map<string, KnownPerson>();

const keyOf = (staffId: string): string => staffId.trim().toUpperCase();

/** Remembers the person of one staff ID, as a server row said it. A row without a name is not remembered. */
export function rememberPerson(person: { staffId: string; name?: string | null; department?: string | null }): void {
  const key = keyOf(person.staffId);
  const name = person.name?.trim() ?? '';
  if (key === '') return;
  people.delete(key);
  if (name === '') return;
  const department = person.department?.trim() ? person.department.trim() : null;
  people.set(key, { name, department });
  while (people.size > MAX_PEOPLE) {
    const oldest = people.keys().next().value;
    if (oldest === undefined) break;
    people.delete(oldest);
  }
}

/** The person the list showed for this staff ID, or null when it has not shown one. */
export function knownPerson(staffId: string): KnownPerson | null {
  return people.get(keyOf(staffId)) ?? null;
}

/** Forgets everyone. For the tests, and for sign-out. */
export function forgetPeople(): void {
  people.clear();
}

// What one approver looked up on a shared phone must not title a screen for the next person.
registerWipeHook('wifi.admin.people', () => {
  forgetPeople();
});
