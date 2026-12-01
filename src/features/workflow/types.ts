/**
 * The three types every Wave B module shares (master plan section 5.3 and wave-B.md section 2.2).
 */

/**
 * A person, as the API sends one: `id` is `users.id` (null for someone who is not a user, such as a guest) and
 * `staff_id` is the staff ID the people at the resort know.
 */
export type Person = {
  id: number | null;
  staff_id: string;
  name: string;
  department?: string | null;
  position?: string | null;
  avatar_url?: string | null;
};

/**
 * One step of an approval route.
 *  - `done`: finished (approved, or submitted).
 *  - `now`: the step that waits for someone to act.
 *  - `waiting`: not started yet.
 *  - `rejected`: the step where the request was refused.
 * `by` is who did it (or who has to), `at` is the time as text the screen already formatted, `remarks` is a
 * reason or a note.
 */
export type Step = {
  key: string;
  label: string;
  state: 'done' | 'now' | 'waiting' | 'rejected';
  by?: string | null;
  at?: string | null;
  remarks?: string | null;
};

/**
 * What the signed-in person may do with one record (`can` of an API resource): action name to yes or no. The
 * server works it out with the same rule it enforces; the app only hides the buttons that would be refused.
 */
export type Can = Record<string, boolean>;
