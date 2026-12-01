import { INITIAL_SESSION, hasSession, reduceSession } from '../../session';
import type { Me, SessionCore, SessionEvent, SessionStatus, SessionUser } from '../../types';

const user: SessionUser = {
  id: 7,
  staff_id: 'TEST0001',
  name: 'Test Person',
  role: 'Employee',
  department: 'Front Office',
  position: 'Agent',
  avatar_url: '',
};

function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    user: { ...user, email: null, executive_office: false },
    forced: null,
    shared_device: false,
    signin: { pin: 'active', passkeys: null, google: null, apple: null, prompt: null },
    capabilities: ['home.access'],
    quick_actions: [],
    versions: { me: 1, settings: 1 },
    ...overrides,
  };
}

function at(status: SessionStatus, extra: Partial<SessionCore> = {}): SessionCore {
  const open = status !== 'booting' && status !== 'signedOut';
  return {
    ...INITIAL_SESSION,
    status,
    user: open ? user : null,
    userId: open ? user.id : null,
    me: open ? makeMe() : null,
    forced: status === 'forced:first_login' ? 'first_login' : status === 'forced:new_pin' ? 'new_pin' : null,
    ...extra,
  };
}

const booted = (over: Partial<Extract<SessionEvent, { type: 'booted'; signedIn: true }>> = {}): SessionEvent => ({
  type: 'booted',
  signedIn: true,
  user: null,
  userId: user.id,
  me: null,
  forced: null,
  shared: false,
  locked: false,
  ...over,
});

const loggedIn = (forced: 'first_login' | 'new_pin' | null = null, shared = false): SessionEvent => ({
  type: 'loggedIn',
  user,
  me: null,
  forced,
  shared,
  method: 'password',
});

describe('reduceSession: every transition', () => {
  const table: [string, SessionCore, SessionEvent, SessionStatus][] = [
    // boot
    ['booting, no token', at('booting'), { type: 'booted', signedIn: false, shared: false }, 'signedOut'],
    ['booting, token', at('booting'), booted(), 'signedIn'],
    ['booting, token, cold-start lock', at('booting'), booted({ locked: true }), 'locked'],
    ['booting, token, lock but shared phone', at('booting'), booted({ locked: true, shared: true }), 'signedIn'],
    ['booting, token, forced password', at('booting'), booted({ forced: 'first_login' }), 'forced:first_login'],
    ['booting, token, forced PIN', at('booting'), booted({ forced: 'new_pin' }), 'forced:new_pin'],
    ['booting, forced and locked: lock wins', at('booting'), booted({ forced: 'new_pin', locked: true }), 'locked'],
    ['booted is ignored when not booting (signedIn)', at('signedIn'), { type: 'booted', signedIn: false, shared: false }, 'signedIn'],
    ['booted is ignored when not booting (signedOut)', at('signedOut'), booted(), 'signedOut'],

    // sign-in
    ['signedOut, sign in', at('signedOut'), loggedIn(), 'signedIn'],
    ['signedOut, sign in, first login', at('signedOut'), loggedIn('first_login'), 'forced:first_login'],
    ['signedOut, sign in, new PIN', at('signedOut'), loggedIn('new_pin'), 'forced:new_pin'],
    ['booting, hand-off sign in', at('booting'), loggedIn(), 'signedIn'],
    ['locked, a new sign in replaces the lock', at('locked'), loggedIn(), 'signedIn'],

    // forced steps
    ['forced:first_login, password changed, PIN next', at('forced:first_login'), { type: 'forcedChanged', forced: 'new_pin' }, 'forced:new_pin'],
    ['forced:first_login, password changed, nothing next', at('forced:first_login'), { type: 'forcedChanged', forced: null }, 'signedIn'],
    ['forced:new_pin, PIN chosen', at('forced:new_pin'), { type: 'forcedChanged', forced: null }, 'signedIn'],
    ['signedIn, a 409 says first_login', at('signedIn'), { type: 'forcedChanged', forced: 'first_login' }, 'forced:first_login'],
    ['signedIn, a 409 says new_pin', at('signedIn'), { type: 'forcedChanged', forced: 'new_pin' }, 'forced:new_pin'],
    ['signedOut, a late forced event is ignored', at('signedOut'), { type: 'forcedChanged', forced: 'new_pin' }, 'signedOut'],
    ['booting, forced event is ignored', at('booting'), { type: 'forcedChanged', forced: 'new_pin' }, 'booting'],

    // /me
    ['signedIn, me says forced', at('signedIn'), { type: 'meLoaded', me: makeMe({ forced: 'new_pin' }), shared: false }, 'forced:new_pin'],
    ['forced, me says nothing pending', at('forced:new_pin'), { type: 'meLoaded', me: makeMe(), shared: false }, 'signedIn'],
    ['signedIn, me again', at('signedIn'), { type: 'meLoaded', me: makeMe(), shared: false }, 'signedIn'],
    ['locked stays locked when me arrives', at('locked'), { type: 'meLoaded', me: makeMe(), shared: false }, 'locked'],
    ['locked comes down when me says shared', at('locked'), { type: 'meLoaded', me: makeMe({ shared_device: true }), shared: true }, 'signedIn'],
    ['signedOut, a late me is ignored', at('signedOut'), { type: 'meLoaded', me: makeMe(), shared: false }, 'signedOut'],
    ['booting, me is ignored', at('booting'), { type: 'meLoaded', me: makeMe(), shared: false }, 'booting'],

    // lock
    ['signedIn locks', at('signedIn'), { type: 'locked' }, 'locked'],
    ['forced locks too', at('forced:new_pin'), { type: 'locked' }, 'locked'],
    ['shared phone never locks', at('signedIn', { shared: true }), { type: 'locked' }, 'signedIn'],
    ['signedOut never locks', at('signedOut'), { type: 'locked' }, 'signedOut'],
    ['booting never locks', at('booting'), { type: 'locked' }, 'booting'],
    ['locked, unlock', at('locked'), { type: 'unlocked' }, 'signedIn'],
    ['locked with a forced step, unlock lands on the forced screen', at('locked', { forced: 'new_pin' }), { type: 'unlocked' }, 'forced:new_pin'],
    ['unlock when nothing is locked changes nothing', at('signedIn'), { type: 'unlocked' }, 'signedIn'],
    ['shared mode switched on while locked takes the lock down', at('locked'), { type: 'sharedChanged', shared: true }, 'signedIn'],

    // sign-out
    ['signedIn, sign out', at('signedIn'), { type: 'signedOut', reason: 'user', shared: false }, 'signedOut'],
    ['forced, sign out', at('forced:first_login'), { type: 'signedOut', reason: 'user', shared: false }, 'signedOut'],
    ['locked, sign out', at('locked'), { type: 'signedOut', reason: 'lock', shared: false }, 'signedOut'],
    ['booting, sign out', at('booting'), { type: 'signedOut', reason: null, shared: false }, 'signedOut'],
    ['signedOut stays signedOut', at('signedOut'), { type: 'signedOut', reason: 'idle', shared: false }, 'signedOut'],
  ];

  it.each(table)('%s', (_name, from, event, expected) => {
    expect(reduceSession(from, event).status).toBe(expected);
  });
});

describe('reduceSession: what the state carries', () => {
  it('keeps a pending forced step while locked and restores it', () => {
    const locked = reduceSession(at('forced:new_pin'), { type: 'locked' });
    expect(locked.status).toBe('locked');
    expect(locked.forced).toBe('new_pin');
    expect(reduceSession(locked, { type: 'unlocked' }).status).toBe('forced:new_pin');
  });

  it('a forced step that clears while locked is applied when unlocking', () => {
    const locked = reduceSession(at('forced:new_pin'), { type: 'locked' });
    const cleared = reduceSession(locked, { type: 'forcedChanged', forced: null });
    expect(cleared.status).toBe('locked');
    expect(reduceSession(cleared, { type: 'unlocked' }).status).toBe('signedIn');
  });

  it('sign-out clears the person, me, forced step and method, and records the reason', () => {
    const out = reduceSession(at('signedIn', { method: 'pin', forced: null }), { type: 'signedOut', reason: 'token_idle', shared: false });
    expect(out).toEqual({ ...INITIAL_SESSION, status: 'signedOut', signOutReason: 'token_idle' });
  });

  it('sign-out keeps the phone-level shared flag for the sign-in screen', () => {
    const out = reduceSession(at('signedIn', { shared: true }), { type: 'signedOut', reason: 'end_shift', shared: true });
    expect(out.shared).toBe(true);
    expect(out.user).toBeNull();
  });

  it('sign-in clears the reason of the last sign-out and records the method', () => {
    const out = reduceSession(at('signedOut', { signOutReason: 'idle' }), { ...(loggedIn() as object), method: 'google' } as SessionEvent);
    expect(out.signOutReason).toBeNull();
    expect(out.method).toBe('google');
    expect(out.userId).toBe(user.id);
  });

  it('meLoaded replaces the person and the capabilities', () => {
    const me = makeMe({ capabilities: ['exit_pass.approve', 'home.access'] });
    const out = reduceSession(at('signedIn'), { type: 'meLoaded', me, shared: false });
    expect(out.me).toBe(me);
    expect(out.user?.staff_id).toBe('TEST0001');
  });

  it('a boot without a cached me still knows the user id', () => {
    const out = reduceSession(at('booting'), booted({ userId: 42 }));
    expect(out.userId).toBe(42);
    expect(out.user).toBeNull();
    expect(out.me).toBeNull();
  });

  it('returns the same object for an event that changes nothing', () => {
    const state = at('signedIn');
    expect(reduceSession(state, { type: 'unlocked' })).toBe(state);
    expect(reduceSession(state, { type: 'reasonCleared' })).toBe(state);
    expect(reduceSession(state, { type: 'forcedChanged', forced: null })).toBe(state);
    expect(reduceSession(state, { type: 'sharedChanged', shared: false })).toBe(state);
  });

  it('reasonCleared removes the reason', () => {
    const out = reduceSession(at('signedOut', { signOutReason: 'password_changed' }), { type: 'reasonCleared' });
    expect(out.signOutReason).toBeNull();
  });

  it('hasSession is true for every status except booting and signedOut', () => {
    const statuses: SessionStatus[] = ['booting', 'signedOut', 'locked', 'forced:first_login', 'forced:new_pin', 'signedIn'];
    expect(statuses.filter((status) => hasSession({ status }))).toEqual(['locked', 'forced:first_login', 'forced:new_pin', 'signedIn']);
  });
});
