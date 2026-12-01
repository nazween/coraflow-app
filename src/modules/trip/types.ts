/**
 * The types of the trip module (wave B plan 3.3). The field names are the API's own (snake_case), so a trip read from the
 * server, a trip written to the cache and a body sent to the server all use one spelling.
 *
 * Part 1 (this task) reads trips and joins and leaves them. Part 2 (manage, history, security) reads the same shapes, so the
 * lists it adds fit the cache helpers here.
 */
import type { Person } from '@/features/workflow';

/** The lists a trip can be asked for. Everybody may ask for `upcoming`; the other three need a capability (part 2). */
export const TRIP_SCOPES = ['upcoming', 'history', 'manage', 'security'] as const;
export type TripScope = (typeof TRIP_SCOPES)[number];

/** The stored status in lower case. A status a newer server adds is read as `closed`, which hides every action. */
export const TRIP_STATUSES = ['open', 'closed', 'cancelled'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

/** What the signed-in person may do with this trip. The server works it out; the app only hides the buttons it would refuse. */
export type TripCan = {
  join: boolean;
  leave: boolean;
  manage: boolean;
  roll_call: boolean;
};

export interface Trip {
  id: number;
  name: string;
  /** ISO 8601 with +05:00, or null when the stored date cannot be read. */
  departure_at: string | null;
  return_at: string | null;
  location: string | null;
  max_participants: number;
  /** Staff and guests together. */
  participants_count: number;
  /** Never below zero. */
  seats_left: number;
  status: TripStatus;
  /** `Private` or `Public`. */
  visibility: string;
  /** The department the trip is for, or null for everybody. */
  department: string | null;
  created_by: Person | null;
  /** Security marked the trip as left. */
  departed: boolean;
  returned: boolean;
  /** The signed-in person is on the trip. */
  joined: boolean;
  can: TripCan;
  /** The website's public registration link. Sent only to a manager of the trip. */
  public_url?: string;
}

/** One staff member on a trip. The presence marks are sent only to a manager of the trip and to Security. */
export interface TripStaff {
  person: Person;
  present_out?: boolean;
  present_back?: boolean;
}

/** A guest of the trip (someone who has no account). The contact number is sent only to a manager and to Security. */
export interface TripGuest {
  id: number;
  name: string;
  organization: string | null;
  contact_number?: string | null;
  present_out?: boolean;
  present_back?: boolean;
}

/** One line of the trip's activity trail. Sent only to the role Admin. */
export interface TripActivityEntry {
  /** ISO 8601. */
  at: string | null;
  /** The server's own words for the time ("Sat 21 Nov, 10:12"), when it sends them. */
  at_label: string | null;
  text: string;
}

export interface TripDetail extends Trip {
  staff: TripStaff[];
  third_party: TripGuest[];
  /** Present only when the server sent it (the role Admin). */
  activity?: TripActivityEntry[];
}

/** GET /trips/{id}/participants: names and departments only, for everybody. */
export interface TripParticipants {
  staff: { person: Person }[];
  third_party: { id: number; name: string; organization: string | null }[];
  total: number;
  max: number;
}

/** What the outbox is still to send for a trip. */
export type PendingChange = 'join' | 'leave';
