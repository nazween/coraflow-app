/**
 * What the approver screens work with: the app's own picture of the server's answers (api.ts turns the checked answers into
 * these). No type here has a place for somebody else's code except `AdminUserCode`, the single person the approver opened.
 */
import type { WifiStatus } from '../types';

/** A person as the server's `PersonRef` names them. */
export interface WifiPerson {
  /** users.id */
  id: number;
  /** The staff ID people at the resort know. */
  staffId: string;
  name: string;
  avatarUrl: string | null;
  department: string | null;
}

/** One request for another device, as the Requests pane draws it. */
export interface WifiRequest {
  id: number;
  person: WifiPerson;
  /** What the person can use now. */
  currentLimit: number;
  /** What they ask for. */
  requestedLimit: number;
  reason: string;
  status: string;
  /** ISO 8601 with an offset, or null. */
  createdAt: string | null;
  reviewedAt: string | null;
}

/**
 * One row of the staff WiFi codes list. The server's row also holds the person's plain code; it is left out here on purpose,
 * so that the list (and its cache entry) never holds one.
 */
export interface AdminCodeRow {
  /** The code row's id (what reset and the MAC lock are addressed by). */
  id: number;
  person: WifiPerson;
  deviceLimit: number;
  macLock: boolean;
  devicesOnline: number;
  status: WifiStatus;
  lastRotatedAt: string | null;
}

/** One person's code state, for the card on their profile. The code is secret: never logged, never persisted. */
export interface AdminUserCode {
  /** The code row's id, or null for a person with no code row. */
  id: number | null;
  /** The person has a code row. */
  exists: boolean;
  /** The plain code, or null. */
  code: string | null;
  deviceLimit: number | null;
  devicesOnline: number;
  macLock: boolean;
  status: WifiStatus;
  /** What the gateway said when the last change failed. */
  error: string | null;
  lastRotatedAt: string | null;
}
