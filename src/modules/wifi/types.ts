/** The WiFi screen's own picture of the server's answer: what api.ts turns GET /wifi into. */

/** none: no code yet · active: the code works · pending_sync: a change is being applied on site · failed: the last one did not go through. */
export type WifiStatus = 'none' | 'active' | 'pending_sync' | 'failed';

export interface WifiDevice {
  /** Stable for a device with an address; the list position stands in for one without. */
  key: string;
  /** The address the server wants back to sign the device out, or null (such a device cannot be signed out here). */
  mac: string | null;
  /** The end of the address for the row ("…9C:21:7F"), or null. */
  macTail: string | null;
  /** The device's own name, or "Device". */
  name: string;
  /** When the session started (ISO 8601 with an offset), or null. */
  since: string | null;
  /** The server is already signing it out. */
  signingOut: boolean;
}

export interface WifiPendingRequest {
  id: number;
  requestedLimit: number;
  createdAt: string | null;
}

export interface WifiState {
  /** A readable code exists. */
  hasCode: boolean;
  status: WifiStatus;
  /** The plain code, or null. Secret: never logged, never in a query key, never in the persisted cache. */
  code: string | null;
  /** The two words and the digits (["coral", "moon", "47"]), or [code] when the code does not split. */
  parts: string[];
  rotatedAt: string | null;
  deviceLimit: number;
  maxDevices: number;
  devices: WifiDevice[];
  devicesUsed: number;
  resets: { limit: number; left: number; retryAfter: number | null };
  request: { pending: WifiPendingRequest | null; canRequest: boolean; atMaximum: boolean };
  /** The approver account (capability wifi.admin): the segmented control of task A-APP-51 reads these two. */
  isApprover: boolean;
  pendingRequests: number;
}

/** What the screen shows as "the code": the live answer's code, or the last one kept on this phone. */
export interface WifiCodeView {
  /** The unbroken code, which is what Copy puts on the clipboard. */
  code: string;
  parts: string[];
  /** live: from the last answer of the server · saved: read from this phone's secure store. */
  source: 'live' | 'saved';
  /** When the code was last read from the server (epoch milliseconds), or null. */
  asOf: number | null;
  rotatedAt: string | null;
}
