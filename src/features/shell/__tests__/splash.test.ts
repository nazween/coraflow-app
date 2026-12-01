import * as SplashScreen from 'expo-splash-screen';

import { SPLASH_MAX_MS, holdSplash, markFontsReady, markGateSettled, resetSplashForTests } from '../splash';

beforeEach(() => {
  jest.useFakeTimers();
  resetSplashForTests();
});

afterEach(() => {
  resetSplashForTests();
  jest.useRealTimers();
});

describe('the splash screen', () => {
  it('is held once, however often it is asked', () => {
    holdSplash();
    holdSplash();
    expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalledTimes(1);
  });

  it('goes only when the fonts are ready and the gate is in place', () => {
    holdSplash();
    markFontsReady();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    markGateSettled();
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });

  it('goes in either order, and only once', () => {
    holdSplash();
    markGateSettled();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    markFontsReady();
    markGateSettled();
    markFontsReady();
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });

  it('never stays for ever: a time limit releases it', () => {
    holdSplash();
    jest.advanceTimersByTime(SPLASH_MAX_MS - 1);
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2);
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });
});
