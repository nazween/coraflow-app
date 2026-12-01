import { act, fireEvent, render, screen } from '@testing-library/react-native';
import vm from 'node:vm';
import React from 'react';

import { getRequest, requestPage, resetBridgeForTests } from '../bridge';
import { HandoffHost, HandoffWebView, INJECTED_JAVASCRIPT } from '../HandoffWebView';

const BASE = 'https://portal.example.test';
const URL = `${BASE}/auth/app/migrate?challenge=${'h'.repeat(43)}`;
const AGENT = 'CoraFlow/3.0.0 (ios; build 201) CoraFlowSignin/3';
const CODE = 'c0de'.repeat(16);

const view = () => screen.getByTestId('handoff-webview', { includeHiddenElements: true });
const message = (data: unknown, url: string = `${BASE}/auth/app/migrate`) => ({ nativeEvent: { data, url } });

afterEach(() => resetBridgeForTests());

describe('HandoffWebView: the web view itself', () => {
  it('loads the migrate URL on the shared default store, not incognito, with the app user agent added', async () => {
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={jest.fn()} />);

    expect(view().props).toMatchObject({
      source: { uri: URL },
      sharedCookiesEnabled: true,
      incognito: false,
      applicationNameForUserAgent: AGENT,
    });
    expect(view().props.applicationNameForUserAgent).toContain('CoraFlowSignin/3');
  });

  it('is hidden: one transparent pixel that ignores touches and screen readers', async () => {
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={jest.fn()} />);

    expect(view().props).toMatchObject({
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    for (const style of [view().props.style, view().props.containerStyle]) {
      expect(style).toMatchObject({ width: 1, height: 1, opacity: 0, position: 'absolute' });
    }
  });

  it('injects JavaScript that posts document.body.innerText to the app', async () => {
    const posted: string[] = [];
    const sandbox = {
      window: { ReactNativeWebView: { postMessage: (text: string) => posted.push(text) } },
      document: { body: { innerText: '{"code":null}' } },
    };
    vm.runInNewContext(INJECTED_JAVASCRIPT, sandbox);
    expect(posted).toEqual(['{"code":null}']);

    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={jest.fn()} />);
    expect(view().props.injectedJavaScript).toBe(INJECTED_JAVASCRIPT);
  });

  it('keeps the injected JavaScript quiet on a page with no body or no bridge', async () => {
    const noBody = { window: { ReactNativeWebView: { postMessage: jest.fn() } }, document: { body: null } };
    expect(() => vm.runInNewContext(INJECTED_JAVASCRIPT, noBody)).not.toThrow();
    expect(noBody.window.ReactNativeWebView.postMessage).toHaveBeenCalledWith('');
    expect(() => vm.runInNewContext(INJECTED_JAVASCRIPT, { window: {}, document: { body: { innerText: 'x' } } })).not.toThrow();
  });
});

describe('HandoffWebView: what it believes', () => {
  it('reports the text of a message from the portal, once', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'message', message(JSON.stringify({ code: CODE })));
    await fireEvent(view(), 'message', message('{"code":null}'));

    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith(JSON.stringify({ code: CODE }));
  });

  it('reports another portal page (the login page after a redirect) at once, as it is', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'message', message('Sign in\nStaff ID', `${BASE}/login`));

    expect(onResult).toHaveBeenCalledWith('Sign in\nStaff ID');
  });

  it('keeps waiting past a page at the migrate URL that is not the answer (a challenge or error page)', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'message', message('Checking your browser', `${URL}&__cf_chl_rt_tk=t0k`));
    await fireEvent(view(), 'message', message('{"message":"Too Many Attempts."}', URL));
    expect(onResult).not.toHaveBeenCalled();

    await fireEvent(view(), 'message', message(JSON.stringify({ code: CODE }), URL));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith(JSON.stringify({ code: CODE }));
  });

  it('ignores a message from any other origin, and keeps waiting', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'message', message(JSON.stringify({ code: CODE }), 'https://evil.test/auth/app/migrate'));
    await fireEvent(view(), 'message', message(JSON.stringify({ code: CODE }), `${BASE}.evil.test/`));
    await fireEvent(view(), 'message', message(JSON.stringify({ code: CODE }), 'http://portal.example.test/'));
    await fireEvent(view(), 'message', { nativeEvent: { data: JSON.stringify({ code: CODE }) } });
    expect(onResult).not.toHaveBeenCalled();

    await fireEvent(view(), 'message', message('{"code":null}'));
    expect(onResult).toHaveBeenCalledWith('{"code":null}');
  });

  it('ignores a message that is not text', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'message', message({ code: CODE }));
    await fireEvent(view(), 'message', message(undefined));

    expect(onResult).not.toHaveBeenCalled();
  });

  it('ends with null when the load fails', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    await fireEvent(view(), 'error', { nativeEvent: { description: 'offline' } });

    expect(onResult).toHaveBeenCalledWith(null);
  });

  it('does not end on an HTTP error, so a later clean load still counts (the time limit ends it otherwise)', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    expect(view().props.onHttpError).toBeUndefined();
    await fireEvent(view(), 'message', message('Too Many Requests', URL));
    expect(onResult).not.toHaveBeenCalled();

    await fireEvent(view(), 'message', message('{"code":null}', URL));
    expect(onResult).toHaveBeenCalledWith('{"code":null}');
  });
});

describe('HandoffWebView: it never leaves the portal', () => {
  const request = (url: string, isTopFrame = true) => ({ url, isTopFrame, navigationType: 'other' });
  const allows = (url: string, isTopFrame?: boolean) => view().props.onShouldStartLoadWithRequest(request(url, isTopFrame));

  it('lets pages of the portal load', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    expect(allows(URL)).toBe(true);
    expect(allows(`${BASE}/login`)).toBe(true);
    expect(allows('about:blank')).toBe(true);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('refuses another origin and ends the hand-off with null', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    expect(allows('https://evil.test/')).toBe(false);
    expect(onResult).toHaveBeenCalledWith(null);
  });

  it('refuses another origin inside a frame without ending the hand-off', async () => {
    const onResult = jest.fn();
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={onResult} />);

    expect(allows('https://evil.test/', false)).toBe(false);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('opens no windows of its own', async () => {
    await render(<HandoffWebView url={URL} userAgent={AGENT} onResult={jest.fn()} />);
    expect(view().props).toMatchObject({ javaScriptCanOpenWindowsAutomatically: false, setSupportMultipleWindows: false });
  });
});

describe('HandoffHost', () => {
  it('renders nothing while no page is wanted', async () => {
    await render(<HandoffHost />);
    expect(screen.queryByTestId('handoff-webview', { includeHiddenElements: true })).toBeNull();
  });

  it('mounts the web view for a requested page, hands its text to the requester and unmounts it', async () => {
    await render(<HandoffHost />);
    const controller = new AbortController();

    let pending!: Promise<string | null>;
    await act(async () => {
      pending = requestPage(URL, controller.signal);
    });

    expect(view().props.source).toEqual({ uri: URL });
    expect(view().props.applicationNameForUserAgent).toContain('CoraFlowSignin/3');

    await fireEvent(view(), 'message', message('{"code":null}'));

    await expect(pending).resolves.toBe('{"code":null}');
    expect(screen.queryByTestId('handoff-webview', { includeHiddenElements: true })).toBeNull();
    expect(getRequest()).toBeNull();
  });

  it('unmounts the web view when the request is aborted', async () => {
    await render(<HandoffHost />);
    const controller = new AbortController();

    let pending!: Promise<string | null>;
    await act(async () => {
      pending = requestPage(URL, controller.signal);
    });
    expect(view()).toBeTruthy();

    await act(async () => controller.abort());

    await expect(pending).resolves.toBeNull();
    expect(screen.queryByTestId('handoff-webview', { includeHiddenElements: true })).toBeNull();
  });

  it('answers null at once for a signal that is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(requestPage(URL, controller.signal)).resolves.toBeNull();
    expect(getRequest()).toBeNull();
  });
});
