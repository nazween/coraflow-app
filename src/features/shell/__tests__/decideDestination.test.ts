import { DESTINATION_HREF, decideDestination, isAllowedHere, type GateInput } from '../useBootGate';

const base: GateInput = { status: 'signedIn', handoffDone: true, settingsSettled: true, mustUpgrade: false, webMode: false };
const decide = (over: Partial<GateInput>) => decideDestination({ ...base, ...over });

describe('the route decision for each session state', () => {
  it('booting shows the splash', () => {
    expect(decide({ status: 'booting' })).toBe('splash');
  });

  it('signedOut goes to the sign-in entry once the hand-off is over', () => {
    expect(decide({ status: 'signedOut' })).toBe('signedOut');
    expect(DESTINATION_HREF.signedOut).toBe('/');
  });

  it('signedOut keeps the splash while the hand-off may still sign the person in', () => {
    expect(decide({ status: 'signedOut', handoffDone: false })).toBe('splash');
  });

  it('a signed-in session does not wait for the hand-off', () => {
    expect(decide({ status: 'signedIn', handoffDone: false })).toBe('signedIn');
  });

  it('forced steps go to their forced screen', () => {
    expect(decide({ status: 'forced:first_login' })).toBe('forced:first_login');
    expect(decide({ status: 'forced:new_pin' })).toBe('forced:new_pin');
    expect(DESTINATION_HREF['forced:first_login']).toBe('/(auth)/forced-password');
    expect(DESTINATION_HREF['forced:new_pin']).toBe('/(auth)/forced-pin');
  });

  it('locked goes to the lock screen', () => {
    expect(decide({ status: 'locked' })).toBe('locked');
    expect(DESTINATION_HREF.locked).toBe('/lock');
  });

  it('signedIn goes to Home', () => {
    expect(decide({ status: 'signedIn' })).toBe('signedIn');
    expect(DESTINATION_HREF.signedIn).toBe('/(tabs)/home');
  });

  it('waits for the settings (the splash holds)', () => {
    expect(decide({ settingsSettled: false })).toBe('splash');
    expect(decide({ status: 'signedOut', settingsSettled: false })).toBe('splash');
  });

  it('web mode goes to /web, for a signed-in and a signed-out phone alike', () => {
    expect(decide({ webMode: true })).toBe('web');
    expect(decide({ webMode: true, status: 'signedOut' })).toBe('web');
    expect(decide({ webMode: true, status: 'locked' })).toBe('web');
    expect(DESTINATION_HREF.web).toBe('/web');
  });

  it('a version below the minimum, or a 426, goes to /update-required with no way past it', () => {
    expect(decide({ mustUpgrade: true })).toBe('update');
    expect(decide({ mustUpgrade: true, status: 'signedOut' })).toBe('update');
    expect(decide({ mustUpgrade: true, status: 'forced:new_pin' })).toBe('update');
    expect(decide({ mustUpgrade: true, webMode: true })).toBe('update');
    expect(DESTINATION_HREF.update).toBe('/update-required');
  });

  it('an update gate still waits for the boot to know who is there', () => {
    expect(decide({ mustUpgrade: true, status: 'booting' })).toBe('splash');
  });
});

describe('isAllowedHere (is the person already on a screen that belongs to the destination?)', () => {
  it('signed out: the index, the sign-in screens and the hand-off, but not the forced ones', () => {
    expect(isAllowedHere('signedOut', [])).toBe(true);
    expect(isAllowedHere('signedOut', ['(auth)', 'sign-in'])).toBe(true);
    expect(isAllowedHere('signedOut', ['(auth)', 'pin'])).toBe(true);
    expect(isAllowedHere('signedOut', ['(auth)', 'forgot'])).toBe(true);
    expect(isAllowedHere('signedOut', ['handoff'])).toBe(true);
    expect(isAllowedHere('signedOut', ['(auth)', 'forced-password'])).toBe(false);
    expect(isAllowedHere('signedOut', ['(auth)', 'forced-pin'])).toBe(false);
    expect(isAllowedHere('signedOut', ['(tabs)', 'home'])).toBe(false);
    expect(isAllowedHere('signedOut', ['m', 'exit_pass'])).toBe(false);
    expect(isAllowedHere('signedOut', ['lock'])).toBe(false);
  });

  it('forced: only its own forced screen', () => {
    expect(isAllowedHere('forced:first_login', ['(auth)', 'forced-password'])).toBe(true);
    expect(isAllowedHere('forced:first_login', ['(auth)', 'forced-pin'])).toBe(false);
    expect(isAllowedHere('forced:first_login', ['(auth)', 'sign-in'])).toBe(false);
    expect(isAllowedHere('forced:new_pin', ['(auth)', 'forced-pin'])).toBe(true);
    expect(isAllowedHere('forced:new_pin', ['(tabs)', 'home'])).toBe(false);
  });

  it('locked: only the lock screen', () => {
    expect(isAllowedHere('locked', ['lock'])).toBe(true);
    expect(isAllowedHere('locked', ['(tabs)', 'home'])).toBe(false);
  });

  it('signed in: the tabs, module screens and the not-found page, nothing of sign-in, lock, web or update', () => {
    expect(isAllowedHere('signedIn', ['(tabs)', 'home'])).toBe(true);
    expect(isAllowedHere('signedIn', ['(tabs)', 'apps'])).toBe(true);
    expect(isAllowedHere('signedIn', ['m', 'exit_pass', '[id]'])).toBe(true);
    expect(isAllowedHere('signedIn', ['+not-found'])).toBe(true);
    expect(isAllowedHere('signedIn', [])).toBe(false);
    expect(isAllowedHere('signedIn', ['(auth)', 'sign-in'])).toBe(false);
    expect(isAllowedHere('signedIn', ['(auth)', 'forced-pin'])).toBe(false);
    expect(isAllowedHere('signedIn', ['lock'])).toBe(false);
    expect(isAllowedHere('signedIn', ['web'])).toBe(false);
    expect(isAllowedHere('signedIn', ['update-required'])).toBe(false);
  });

  it('web and update: only their own screen', () => {
    expect(isAllowedHere('web', ['web'])).toBe(true);
    expect(isAllowedHere('web', ['(tabs)', 'home'])).toBe(false);
    expect(isAllowedHere('update', ['update-required'])).toBe(true);
    expect(isAllowedHere('update', ['web'])).toBe(false);
  });

  it('the developer gallery and the probe are not part of the session and stay reachable', () => {
    for (const destination of ['signedOut', 'forced:new_pin', 'locked', 'signedIn', 'web', 'update'] as const) {
      expect(isAllowedHere(destination, ['dev', 'gallery'])).toBe(true);
      expect(isAllowedHere(destination, ['probe'])).toBe(true);
    }
  });
});
