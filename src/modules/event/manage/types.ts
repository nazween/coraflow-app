/**
 * The types of events, part 2 (wave B plan 3.4): what the form holds, and the bodies the app sends to make, change, announce and
 * give places to an event. The field names of a body are the API's own (snake_case); the form's values are the app's own and are
 * turned into a body by `schemas.ts`.
 */
import type { Person } from '@/features/workflow';

import type { TeamJoinMode } from '../types';

export const VISIBILITIES = ['Private', 'Public'] as const;
/** `Public` events get a link anyone can open to sign up; `Private` ones have none. */
export type Visibility = (typeof VISIBILITIES)[number];

export const CHANNELS = ['app', 'whatsapp', 'email', 'both'] as const;
/** How staff are told about an event: a notification in the app, a WhatsApp message, an email, or both messages. */
export type NotifyChannel = (typeof CHANNELS)[number];

/** One team of the builder, as the person is filling it in. */
export interface TeamDraft {
  /** The name typed. Empty means "Team <number>", which the server writes itself. */
  name: string;
  /** Who leads the team, or nobody yet. */
  leader: Person | null;
  /** The people put on the team by the creator ("I will set the teams" only). The leader is not in this list. */
  members: Person[];
}

/** Everything the event form holds. */
export interface EventFormValues {
  name: string;
  /** What kind of event it is ("Tournament"), or empty. */
  type: string;
  description: string;
  /** ISO 8601 with +05:00, or "" while none is chosen. */
  starts_at: string;
  /** ISO 8601 with +05:00, or "" for no end. */
  ends_at: string;
  location: string;
  visibility: Visibility;
  mode: 'individual' | 'team';
  /** The places of an individual event, as typed (digits). A team event's places are teams x players and are not typed. */
  places: string;
  team_count: number;
  players_per_team: number;
  team_join_mode: TeamJoinMode;
  teams: TeamDraft[];
  /** Tell the staff about the new event. */
  notify: boolean;
  notify_channel: NotifyChannel;
}

/** One team of the create body. */
export interface TeamBody {
  name?: string;
  leader_staff_id?: string;
  member_staff_ids?: string[];
}

/** POST /events. */
export interface CreateEventBody {
  name: string;
  type?: string;
  description?: string;
  starts_at: string;
  ends_at?: string;
  location?: string;
  max_participants: number;
  visibility: Visibility;
  notify?: boolean;
  notify_channel?: NotifyChannel;
  mode: 'individual' | 'team';
  team_count?: number;
  players_per_team?: number;
  team_join_mode?: TeamJoinMode;
  teams?: TeamBody[];
}

/**
 * PATCH /events/{id}. Only the fields that changed are sent; `type`, `description` and `ends_at` are null to clear them.
 */
export interface UpdateEventBody {
  name?: string;
  type?: string | null;
  description?: string | null;
  starts_at?: string;
  ends_at?: string | null;
  location?: string;
  max_participants?: number;
  visibility?: Visibility;
}

/** PATCH /events/{id}/capacity. */
export interface CapacityBody {
  max_participants: number;
}

/** POST /events/{id}/broadcast. */
export interface BroadcastBody {
  channel: NotifyChannel;
}

/** What a broadcast answers: how many things the server queued or sent. */
export interface BroadcastResult {
  queued: number;
  invites_created: number;
  whatsapp_sent: number;
  emails_queued: number;
}
