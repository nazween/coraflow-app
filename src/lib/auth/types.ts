/**
 * Types of the auth core. The shapes of the server answers are in master plan sections 5.8 and 6 and in the
 * portal's LoginPayload, MeResource and AppSettings classes.
 */
import type { DeviceInfo } from '@/lib/device';

// ---------------------------------------------------------------------------------------------------------
// The session
// ---------------------------------------------------------------------------------------------------------

/**
 * Where the app is in its life with a person:
 *
 *  - booting             : the app has just started and has not read the stored token yet
 *  - signedOut           : nobody is signed in (the sign-in screens)
 *  - locked              : somebody is signed in but must unlock with Face ID or a fingerprint first
 *  - forced:first_login  : signed in, but must choose a new password before anything else
 *  - forced:new_pin      : signed in, but must choose a new PIN before anything else
 *  - signedIn            : signed in and free to use the app
 */
export type SessionStatus = 'booting' | 'signedOut' | 'locked' | 'forced:first_login' | 'forced:new_pin' | 'signedIn';

/** What the person must do before anything else, as the server says it. `null` = nothing. */
export type ForcedState = 'first_login' | 'new_pin' | null;

/** How a session started. The hand-off, passkey, Google, Apple and recovery tasks pass theirs to acceptLogin. */
export type SignInMethod = 'password' | 'pin' | 'passkey' | 'google' | 'apple' | 'migrate' | 'otp_reset';

/** Why the last session ended. The sign-in screen can turn it into a sentence. */
export type SignOutReason =
  | 'user' // the person chose Sign out
  | 'end_shift' // "End shift" on a shared phone
  | 'idle' // a shared phone was left alone for longer than the idle limit
  | 'lock' // the person left the lock screen through "Use PIN or password"
  | 'reinstall' // a session left in the Keychain by an earlier install of the app
  | 'unauthenticated' // the server answers below: 401 with this code
  | 'account_inactive'
  | 'password_changed'
  | 'token_idle';

/** What signOut() answers. */
export type SignOutResult = 'signed_out' | 'needs_confirmation';

/** The person block of a sign-in answer (the portal's LoginPayload::user). */
export interface SessionUser {
  /** users.id */
  id: number;
  /** users.user_id: what the person types at sign-in. */
  staff_id: string;
  name: string;
  role: string | null;
  department: string | null;
  position: string | null;
  avatar_url: string;
}

/** The person block of GET /me: a SessionUser plus two more keys. */
export interface MeUser extends SessionUser {
  email: string | null;
  executive_office: boolean;
}

export type PinState = 'none' | 'active' | 'locked' | 'reset' | 'unavailable';

/** The "signin" block of GET /me: which ways of signing in the person has set up. */
export interface SigninState {
  pin: PinState;
  /** How many passkeys; null when the account may not have one. */
  passkeys: number | null;
  /** Whether the account is linked; null when it may not use that sign-in. */
  google: boolean | null;
  apple: boolean | null;
  /** Which "Sign in faster" card to show. */
  prompt: 'pin' | 'passkey' | null;
}

/** GET /me. The capabilities come only from here (plan section 6). */
export interface Me {
  user: MeUser;
  forced: ForcedState;
  shared_device: boolean;
  signin: SigninState;
  /** Sorted keys like "exit_pass.approve". */
  capabilities: string[];
  /** The person's own order of home shortcuts. */
  quick_actions: string[];
  versions: { me: number; settings: number };
}

/** The answer of every sign-in method (the portal's LoginPayload::make). */
export interface LoginPayload {
  token: string;
  token_type: string;
  forced: ForcedState;
  /** The PIN trust secret of this phone, or null (no PIN for this person, a shared phone, or a PIN sign-in). */
  device_secret: string | null;
  shared_device: boolean;
  user: SessionUser;
}

/** GET /settings/app (public). */
export interface AppSettings {
  min_supported: { ios: string; android: string };
  latest: { ios: string; android: string };
  mode: 'native' | 'web';
  realtime: {
    versions: boolean;
    socket: boolean;
    scheme: string;
    host: string | null;
    port: number;
    key: string | null;
    poll_seconds: number;
  };
  signin: { password: boolean; pin: boolean; passkey: boolean; google: boolean; apple: boolean };
  uploads: { max_file_mb: number; max_image_mb: number };
  timezone: string;
  server_time: string;
  /**
   * Hours a shared phone may sit unused before it signs itself out. The portal does not send it yet; the app
   * then uses 12 (plan section 5.8).
   */
  shared_idle_hours?: number;
}

// ---------------------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------------------

/** The "device" object of the sign-in calls: getDeviceInfo() plus the shared switch. */
export type DeviceBody = DeviceInfo & { shared: boolean };

export interface LoginRequest {
  user_id: string;
  password: string;
  /** The secret this phone already holds, if any; the server replaces it. */
  device_secret?: string;
  device: DeviceBody;
}

export interface PinLoginRequest {
  user_id: string;
  pin: string;
  device_secret: string;
  device: DeviceBody;
}

export interface FirstLoginPasswordRequest {
  current_password: string;
  password: string;
  password_confirmation: string;
}

export interface NewPinRequest {
  pin: string;
  pin_confirmation: string;
  device_secret?: string;
  /** Needed only when the server answers 403 reason recent_auth_required. */
  current_password?: string;
}

/** The answer of POST /auth/pin/new. `replayed` is true when the server replayed an earlier answer without a secret. */
export interface NewPinAnswer {
  forced: ForcedState;
  device_secret: string | null;
  replayed: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// What the functions give back
// ---------------------------------------------------------------------------------------------------------

export interface LoginResult {
  user: SessionUser;
  forced: ForcedState;
  /** The session's own shared flag from the server. */
  sharedDevice: boolean;
  method: SignInMethod;
}

/** A person to show on the PIN screen: the last one who signed in on this phone. */
export interface PinProfile {
  staffId: string;
  name: string | null;
}

// ---------------------------------------------------------------------------------------------------------
// The state machine
// ---------------------------------------------------------------------------------------------------------

/** What the reducer keeps. */
export interface SessionCore {
  status: SessionStatus;
  user: SessionUser | null;
  /** users.id; known even when `user` is not (a session reopened offline on a shared phone). */
  userId: number | null;
  me: Me | null;
  /** A forced step that is waiting. Kept while the app is locked, so unlocking lands on the right screen. */
  forced: ForcedState;
  /** True when the phone counts as shared: the session's token is shared or the phone was switched to shared. */
  shared: boolean;
  method: SignInMethod | null;
  signOutReason: SignOutReason | null;
}

export type SessionEvent =
  | { type: 'booted'; signedIn: false; shared: boolean }
  | {
      type: 'booted';
      signedIn: true;
      user: SessionUser | null;
      userId: number | null;
      me: Me | null;
      forced: ForcedState;
      shared: boolean;
      locked: boolean;
    }
  | { type: 'loggedIn'; user: SessionUser; me: Me | null; forced: ForcedState; shared: boolean; method: SignInMethod }
  | { type: 'meLoaded'; me: Me; shared: boolean }
  | { type: 'forcedChanged'; forced: ForcedState }
  | { type: 'sharedChanged'; shared: boolean }
  | { type: 'locked' }
  | { type: 'unlocked' }
  | { type: 'signedOut'; reason: SignOutReason | null; shared: boolean }
  | { type: 'reasonCleared' };

// ---------------------------------------------------------------------------------------------------------
// Wiring the shell passes in
// ---------------------------------------------------------------------------------------------------------

/** Things the auth core cannot import itself. The shell passes them in once (configureAuth or AuthProvider). */
export interface AuthConfig {
  /**
   * Deletes this phone's FCM token so that the ended session's pushes stop (resetPushToken of src/lib/push). It is
   * called with no arguments, once for every session that ends, and a failure or a hang (5 s cap) never keeps the
   * person signed in.
   */
  resetPushToken: () => unknown;
  /**
   * Optional, for the shell: clears what the ended session left on the phone besides the token (the app icon
   * badge, notifications in the tray), for example by calling unregisterForPush({ bearer: ended.token }) of
   * src/lib/push. Called together with resetPushToken, with the ended session's own bearer.
   */
  unregisterPush: (ended: { token: string | null }) => unknown;
  /** True when the phone has a connection. Unknown counts as online. */
  isOnline: () => boolean;
  /** Calls the listener when the connection changes; returns a function that stops listening. */
  subscribeOnline: (listener: (online: boolean) => void) => () => void;
  /** Writes of the signed-in person that are still waiting to be sent (the outbox). */
  pendingOutboxCount: () => number | Promise<number>;
  /** Hours a shared phone may sit unused, from settings. Null or missing: 12. */
  sharedIdleHours: number | null;
  /** The clock. Tests pass a fixed one. */
  now: () => number;
}
