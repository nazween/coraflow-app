/**
 * The types of part 2 of the trip module (wave B plan 3.3): the form, what the write endpoints answer, and the roll call.
 * Field names that go over the wire keep the API's own spelling (snake_case).
 */
import type { Person } from '@/features/workflow';

import type { TripDetail } from '../types';

export const VISIBILITIES = ['Private', 'Public'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** What the status control of an edit says. The server takes these words (in any letter case). */
export const EDIT_STATUSES = ['Open', 'Closed', 'Cancelled'] as const;
export type EditStatus = (typeof EDIT_STATUSES)[number];

export const NOTIFY_CHANNELS = ['whatsapp', 'email', 'both'] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

/** Everything the form holds. The file for "Add people from a file" is kept beside it, not in it. */
export interface TripFormValues {
  name: string;
  /** ISO 8601 with +05:00, or '' while nothing is chosen. */
  departure_at: string;
  return_at: string;
  location: string;
  max_participants: number;
  visibility: Visibility;
  /** "A trip for one department". */
  for_department: boolean;
  department: string;
  /** "Tell staff" (create only). */
  notify: boolean;
  notify_channel: NotifyChannel;
  /** Edit only. */
  status: EditStatus;
}

/** What `POST /trips` sends (JSON; with a file it goes as multipart and `notify` becomes 1 or 0). */
export interface CreateBody {
  name: string;
  departure_at: string;
  return_at: string;
  location: string;
  max_participants: number;
  visibility: Visibility;
  department?: string;
  notify?: boolean;
  notify_channel?: NotifyChannel;
}

/** What `PATCH /trips/{id}` sends: only the fields that changed. */
export interface UpdateBody {
  name?: string;
  departure_at?: string;
  return_at?: string;
  location?: string;
  max_participants?: number;
  status?: EditStatus;
  visibility?: Visibility;
}

/** The summary of a people file, on create and on "Import from a file". */
export interface ImportSummary {
  total_rows: number;
  added: number;
  unmatched: number;
  duplicates: number;
  skipped_full: number;
  /** The IDs nobody Active has, as written in the file (with the name when the file has one). */
  unmatched_list: string[];
}

/** What `POST /trips` answers: `existed` is true when the same trip was already there and nothing was created. */
export interface CreateResult {
  trip: TripDetail | null;
  import: ImportSummary | null;
  existed: boolean;
}

/** The two directions of the roll call: the people leaving, and the people coming back. */
export type RollMode = 'depart' | 'return';

export interface RollCallStaff {
  person: Person;
  present_out: boolean;
  present_back: boolean;
}

export interface RollCallGuest {
  id: number;
  name: string;
  organization: string | null;
  present_out: boolean;
  present_back: boolean;
}

export interface RollCall {
  staff: RollCallStaff[];
  third_party: RollCallGuest[];
}

/** What `POST /trips/{id}/roll-call` sends. */
export interface RollCallBody {
  mode: RollMode;
  staff: { staff_id: string; present: boolean }[];
  third_party: { id: number; present: boolean }[];
}

/** What a refusal of the server comes to: the pieces a screen needs to put it under a field or say it in a toast. */
export interface Rejection {
  status: number;
  code: string;
  reason: string | null;
  message: string;
  fields: Record<string, string[]>;
}
