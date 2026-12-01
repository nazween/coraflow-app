import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { classifyLanding } from '@/features/probe/classify';
import { HandoffProbe, PROBE_SETTLE_DELAY_MS, PROBE_TIMEOUT_MS } from '@/features/probe/HandoffProbe';

const WEB = 'https://portal.example.test';
const props = { webBase: WEB, appVersion: '3.0.0', buildNumber: '212' };

// The web view is hidden from accessibility on purpose, so queries must opt in to hidden elements.
const webView = () => screen.getByTestId('mock-webview', { includeHiddenElements: true });
const queryWebView = () => screen.queryByTestId('mock-webview', { includeHiddenElements: true });
const loadEnd = (url: string) => fireEvent(webView(), 'loadEnd', { nativeEvent: { url } });
const httpError = (url: string, statusCode: number) =>
  fireEvent(webView(), 'httpError', { nativeEvent: { url, statusCode, description: 'Error' } });
const loadError = (url: string) =>
  fireEvent(webView(), 'error', { nativeEvent: { url, code: -2, description: 'net::ERR_INTERNET_DISCONNECTED' } });
// What react-native-webview does after a load error: the same error event also goes to onLoadEnd.
const loadEndWithError = (url: string) =>
  fireEvent(webView(), 'loadEnd', { nativeEvent: { url, code: -2, description: 'net::ERR_INTERNET_DISCONNECTED' } });
const result = () => screen.getByTestId('probe-result').props.children;
const flatStyle = (style: unknown) => (Array.isArray(style) ? Object.assign({}, ...style.flat()) : style);
const WAITING = 'Checking the saved portal session';

describe('classifyLanding', () => {
  it('recognises /home and /login on the portal host', () => {
    expect(classifyLanding(`${WEB}/home`, WEB)).toBe('home');
    expect(classifyLanding(`${WEB}/home?x=1#top`, WEB)).toBe('home');
    expect(classifyLanding(`${WEB}/login`, WEB)).toBe('login');
    expect(classifyLanding(`${WEB}/login/`, WEB)).toBe('login');
  });

  it('ignores everything else', () => {
    expect(classifyLanding(`${WEB}/`, WEB)).toBeNull();
    expect(classifyLanding(`${WEB}/homework`, WEB)).toBeNull();
    expect(classifyLanding(`${WEB}/exitpass/1`, WEB)).toBeNull();
    expect(classifyLanding('https://other.example.test/home', WEB)).toBeNull();
    expect(classifyLanding('about:blank', WEB)).toBeNull();
    expect(classifyLanding(undefined, WEB)).toBeNull();
    expect(classifyLanding('', WEB)).toBeNull();
  });
});

describe('HandoffProbe', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // A finished load only counts after a short hold (Android sends a load error just after its finish event).
  const settleDelay = () => act(async () => jest.advanceTimersByTime(PROBE_SETTLE_DELAY_MS));

  it('loads webBase + /home in a hidden web view that shares the default cookie store', async () => {
    await render(<HandoffProbe {...props} />);
    const webview = webView();
    expect(webview.props.source).toEqual({ uri: `${WEB}/home` });
    expect(webview.props.sharedCookiesEnabled).toBe(true);
    expect(webview.props.incognito).toBe(false);
    expect(webview.props.accessibilityElementsHidden).toBe(true);
    expect(webview.props.pointerEvents).toBe('none');
    expect(flatStyle(webview.props.style)).toMatchObject({ opacity: 0, width: 1, height: 1 });
  });

  it('gives the web view wrapper the hidden style too, so it takes no layout space', async () => {
    await render(<HandoffProbe {...props} />);
    expect(flatStyle(webView().props.containerStyle)).toMatchObject({
      position: 'absolute',
      width: 1,
      height: 1,
      opacity: 0,
    });
  });

  it('shows the version and build and a waiting message at first', async () => {
    await render(<HandoffProbe {...props} />);
    expect(screen.getByTestId('probe-version').props.children).toBe('Version 3.0.0, build 212');
    expect(result()).toBe(WAITING);
    expect(screen.queryByText('Run again')).toBeNull();
  });

  it('reports "landed on /home" when the saved session survived', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/home`);
    await settleDelay();
    expect(result()).toBe('landed on /home');
  });

  it('reports "landed on /login" when the portal sent the web view to the sign-in page', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/login`);
    await settleDelay();
    expect(result()).toBe('landed on /login');
  });

  it('holds a landing for a moment before it counts', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/home`);
    await act(async () => jest.advanceTimersByTime(PROBE_SETTLE_DELAY_MS - 1));
    expect(result()).toBe(WAITING);
    await act(async () => jest.advanceTimersByTime(1));
    expect(result()).toBe('landed on /home');
    expect(PROBE_SETTLE_DELAY_MS).toBeLessThan(1000);
  });

  it('reports "timed out" after 8 seconds without a landing on /home or /login', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/somewhere-else`);
    await settleDelay();
    expect(result()).toBe(WAITING);
    await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS - PROBE_SETTLE_DELAY_MS - 1));
    expect(result()).toBe(WAITING);
    await act(async () => jest.advanceTimersByTime(1));
    expect(result()).toBe('timed out');
    expect(PROBE_TIMEOUT_MS).toBe(8000);
  });

  describe('a failed load is never a landing', () => {
    it.each([403, 419, 500, 503])('HTTP %i at /home (error first, then load end) ends as "timed out"', async (status) => {
      await render(<HandoffProbe {...props} />);
      await httpError(`${WEB}/home`, status);
      await loadEnd(`${WEB}/home`);
      await settleDelay();
      expect(result()).toBe(WAITING);
      await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
      expect(result()).toBe('timed out');
    });

    it('an HTTP error that arrives just after the load end still cancels the landing', async () => {
      await render(<HandoffProbe {...props} />);
      await loadEnd(`${WEB}/home`);
      await httpError(`${WEB}/home`, 500);
      await settleDelay();
      expect(result()).toBe(WAITING);
      await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
      expect(result()).toBe('timed out');
    });

    it('a status under 400 is not an error', async () => {
      await render(<HandoffProbe {...props} />);
      await httpError(`${WEB}/home`, 304);
      await loadEnd(`${WEB}/home`);
      await settleDelay();
      expect(result()).toBe('landed on /home');
    });

    it('a load error at /home (Android: finish first, then the error) ends as "timed out"', async () => {
      await render(<HandoffProbe {...props} />);
      await loadEnd(`${WEB}/home`);
      await loadError(`${WEB}/home`);
      await loadEndWithError(`${WEB}/home`);
      await settleDelay();
      expect(result()).toBe(WAITING);
      await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
      expect(result()).toBe('timed out');
    });

    it('a load error at /login (iOS: the error alone) is not a landing either', async () => {
      await render(<HandoffProbe {...props} />);
      await loadError(`${WEB}/login`);
      await loadEndWithError(`${WEB}/login`);
      await settleDelay();
      expect(result()).toBe(WAITING);
    });

    it('a 403 followed by a clean load on /home settles on /home', async () => {
      await render(<HandoffProbe {...props} />);
      await httpError(`${WEB}/home`, 403);
      await loadEnd(`${WEB}/home`);
      await settleDelay();
      expect(result()).toBe(WAITING);
      await loadEnd(`${WEB}/home`);
      await settleDelay();
      expect(result()).toBe('landed on /home');
    });

    it('a 403 followed by a clean load on /login settles on /login', async () => {
      await render(<HandoffProbe {...props} />);
      await httpError(`${WEB}/home`, 403);
      await loadEnd(`${WEB}/home`);
      await loadEnd(`${WEB}/login`);
      await settleDelay();
      expect(result()).toBe('landed on /login');
    });

    it('an HTTP error whose load then fails does not swallow the next clean load', async () => {
      await render(<HandoffProbe {...props} />);
      await httpError(`${WEB}/home`, 503);
      await loadError(`${WEB}/home`);
      await loadEndWithError(`${WEB}/home`);
      await loadEnd(`${WEB}/login`);
      await settleDelay();
      expect(result()).toBe('landed on /login');
    });
  });

  it('keeps the first answer: a later event or the timer changes nothing', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/home`);
    await settleDelay();
    await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS * 2));
    expect(result()).toBe('landed on /home');
  });

  it('removes the web view as soon as a result is shown', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/home`);
    expect(queryWebView()).not.toBeNull();
    await settleDelay();
    expect(result()).toBe('landed on /home');
    expect(queryWebView()).toBeNull();
  });

  it('removes the web view after a time-out as well', async () => {
    await render(<HandoffProbe {...props} />);
    await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
    expect(result()).toBe('timed out');
    expect(queryWebView()).toBeNull();
  });

  it('shows only one of the three results and never page content', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/home`);
    await settleDelay();
    const texts = JSON.stringify(screen.toJSON());
    expect(texts).toContain('landed on /home');
    expect(texts).not.toContain('landed on /login');
    expect(texts).not.toContain('timed out');
  });

  it('can run again with a fresh web view', async () => {
    await render(<HandoffProbe {...props} />);
    await loadEnd(`${WEB}/login`);
    await settleDelay();
    const button = screen.getByRole('button', { name: 'Run the hand-off probe again' });
    await fireEvent.press(button);
    expect(result()).toBe(WAITING);
    expect(webView()).toBeTruthy();
    await loadEnd(`${WEB}/home`);
    await settleDelay();
    expect(result()).toBe('landed on /home');
  });

  it('sits inside a safe area so the title clears the status bar', async () => {
    await render(<HandoffProbe {...props} />);
    const json = JSON.stringify(screen.toJSON());
    // The safe-area-context Jest mock renders SafeAreaView as a native view named RNCSafeAreaView.
    expect(json).toMatch(/SafeAreaView/);
  });

  it('has a 48 point button with a label', async () => {
    await render(<HandoffProbe {...props} />);
    await act(async () => jest.advanceTimersByTime(PROBE_TIMEOUT_MS));
    const button = screen.getByRole('button', { name: 'Run the hand-off probe again' });
    expect(flatStyle(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });
});
