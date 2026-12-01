/**
 * The auth core (parity AUTH-01, 02, 08, 09, 11, 13, 17). Import from `@/lib/auth`.
 *
 * State
 *   useSession() / useMe() / useSessionStatus() / useIsSharedDevice()   read the session in React
 *   getSession()                                                        the same, for code outside React
 *   reduceSession(state, event)                                         the pure state machine
 *   status: booting -> signedOut | locked | forced:first_login | forced:new_pin | signedIn
 *
 * Sign in (all reject with an ApiError the screen maps; see session.ts)
 *   signInWithPassword({staffId, password})      signInWithPin({staffId, pin})
 *   session.acceptLogin(payload, method)         what passkey, Google, Apple, recovery and the hand-off call
 *   currentDeviceSecret(staffId?)                send it with a full sign-in so the server replaces this phone's trust row
 *   getPinProfile()                              who to show on the PIN screen (null: hide PIN)
 *   completeFirstLoginPassword(...) / chooseNewPin(...)   the two forced steps
 *
 * Sign out
 *   signOut({force?})        'signed_out' | 'needs_confirmation' (writes still in the outbox: ask, then force)
 *   endShift()               shared phone: wipes everything including device secrets, online or not
 *   replayPendingLogouts()   sends parked logouts with their own bearer (launch, back online, before sign-in)
 *
 * Wiring (the shell, task F-APP-18)
 *   configureApi({ getToken: getSessionToken, ... })
 *   <AuthProvider CapsProvider={CapsProvider} config={{ resetPushToken, unregisterPush, isOnline, subscribeOnline, pendingOutboxCount, sharedIdleHours }}>
 *     resetPushToken and unregisterPush come from src/lib/push, isOnline and subscribeOnline from NetInfo, sharedIdleHours from settings.
 *     The boot already sends parked logouts at launch; the passkey, Google and Apple screens may call replayPendingLogouts() before their first call.
 *
 * Shared device: isSharedDevice(), setSharedMode(on). Lock: shouldLock(), unlockApp(), setBiometricEnabled().
 */
export { AuthProvider } from './AuthProvider';
export type { AuthProviderProps, CapsProviderComponent } from './AuthProvider';

export {
  deleteDevice,
  getAppSettings,
  getMe,
  parseAppSettings,
  parseLoginPayload,
  parseMe,
  postFirstLoginPassword,
  postLogin,
  postLogout,
  postNewPin,
  postPinLogin,
} from './api';

export {
  LOCK_AFTER_MS,
  UNLOCK_FAILURES_BEFORE_FALLBACK,
  isBiometricAvailable,
  isBiometricEnabled,
  resetUnlockFailures,
  setBiometricEnabled,
  shouldLock,
  unlockWithBiometrics,
} from './lock';
export type { ShouldLockInput, UnlockResult, UnlockStatus } from './lock';

export {
  DEFAULT_SHARED_IDLE_HOURS,
  isIdleExpired,
  isPhoneSharedMode,
  isSessionShared,
  isSharedDevice,
  loadSharedMode,
  setSharedMode,
  sharedIdleLimitMs,
  subscribeShared,
} from './shared';

export {
  END_CALL_TIMEOUT_MS,
  INITIAL_SESSION,
  ME_WAIT_AFTER_LOGIN_MS,
  PENDING_LOGOUT_MAX_AGE_MS,
  acceptLogin,
  attachAuthListeners,
  bootSession,
  chooseNewPin,
  clearSignOutReason,
  completeFirstLoginPassword,
  configureAuth,
  currentDeviceSecret,
  endShift,
  getPendingOutboxCount,
  getPinProfile,
  getSession,
  getSessionToken,
  handleAppState,
  hasHandoffRun,
  hasSession,
  lockApp,
  markHandoffRun,
  reduceSession,
  refreshMe,
  replayPendingLogouts,
  session,
  signInWithPassword,
  signInWithPin,
  signOut,
  unlockApp,
  useIsSharedDevice,
  useMe,
  useSession,
  useSessionStatus,
  useSessionStore,
} from './session';
export type { SessionStore } from './session';

export type {
  AppSettings,
  AuthConfig,
  DeviceBody,
  ForcedState,
  LoginPayload,
  LoginResult,
  Me,
  MeUser,
  NewPinAnswer,
  PinProfile,
  PinState,
  SessionCore,
  SessionEvent,
  SessionStatus,
  SessionUser,
  SigninState,
  SignInMethod,
  SignOutReason,
  SignOutResult,
} from './types';
