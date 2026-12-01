/**
 * The shapes of part 2 of the activity module: who was at an activity, who can be marked, and what an import answers
 * (wave B plan 3.5).
 *
 * An attendee is a row of the portal's `employees` table, not a staff account: its `id` is the number `employee_id` takes,
 * and it has no staff ID or photo.
 */

/** One employee who can be marked present. `name` is the employee's name, or `#<id>` when the table has none. */
export interface Attendee {
  id: number;
  name: string;
  email: string | null;
}

/**
 * One mark of attendance. `id` is the server's mark; a mark that is still waiting in the outbox has the negative id of its
 * employee (`-employee.id`) and `pending: true`, so it shows with a "Sending" mark and nothing can be done to it but taking it back.
 */
export interface Participant {
  id: number;
  employee: Attendee;
  /** When the person was marked, as an ISO text with +05:00. */
  joined_at: string | null;
  /** The `users.id` of whoever marked, or null once that account is gone. */
  marked_by: number | null;
  pending?: boolean;
}

/** One problem of an import: the spreadsheet row (the header is row 1), the column, and the server's sentences. */
export interface ImportFailure {
  row: number;
  attribute: string;
  errors: string[];
}

/**
 * What an import answers. The rows that passed are saved even when others failed; `imported` is true only when no row failed.
 */
export interface ImportResult {
  imported: boolean;
  failures: ImportFailure[];
}

/** True for the mark of a person that has not reached the server yet. */
export function isSending(participant: Pick<Participant, 'id' | 'pending'>): boolean {
  return participant.pending === true || participant.id < 0;
}

/** What to call an attendee: the name, or `#<id>` when the table has none. */
export function attendeeName(attendee: Pick<Attendee, 'id' | 'name'>): string {
  const name = attendee.name.trim();
  return name === '' ? `#${attendee.id}` : name;
}
