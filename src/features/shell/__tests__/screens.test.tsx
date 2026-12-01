import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { env } from '@/env';
import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { confirm } from '@/ui/overlays/confirm';

import { NotFoundScreen } from '../NotFoundScreen';
import { PLACEHOLDER_TITLE, TabPlaceholder } from '../TabPlaceholder';
import { UpdateRequiredScreen } from '../UpdateRequiredScreen';
import { WebModeScreen, decideNavigation, webLoginUrl, webLogoutUrl } from '../WebModeScreen';
import { resetUpgradeForTests } from '../upgrade';
import { resetSettingsForTests } from '../useSettings';
import { WEB_MODE_USER_AGENT } from '../webUserAgent';
import { ANDROID_STORE_URL, IOS_STORE_URL } from '../versions';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const mockSignOut = jest.fn();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  signOut: (...args: unknown[]) => mockSignOut(...args),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

beforeEach(() => {
  jest.clearAllMocks();
  resetAuthForTests();
  resetSettingsForTests();
  resetUpgradeForTests();
  mockSignOut.mockResolvedValue('signed_out');
});

describe('the update-required screen', () => {
  it('has one button, which opens the store page of this platform, and no way past the screen', async () => {
    const openUrl = jest.fn(async () => true);
    await render(<UpdateRequiredScreen openUrl={openUrl} />);

    expect(screen.getByText('Update required')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await fireEvent.press(screen.getByTestId('update-now'));
    expect(openUrl).toHaveBeenCalledWith(env.platform === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL);
  });

  it('says which version is installed', async () => {
    await render(<UpdateRequiredScreen openUrl={jest.fn(async () => true)} />);
    expect(screen.getByTestId('update-detail').props.children).toContain(env.appVersion);
  });

  it('says what to do when the store cannot be opened', async () => {
    const openUrl = jest.fn(async () => {
      throw new Error('no store');
    });
    await render(<UpdateRequiredScreen openUrl={openUrl} />);
    await fireEvent.press(screen.getByTestId('update-now'));
    await flush();
    expect(screen.getByTestId('update-failed')).toBeTruthy();
  });
});

describe('the web-mode screen', () => {
  const view = () => screen.getByTestId('web-mode-view');

  it('opens the portal login full screen with the web user agent, and no persistent web view store', async () => {
    await render(<WebModeScreen webBase="https://portal.test" />);
    expect(view().props.source).toEqual({ uri: 'https://portal.test/login' });
    expect(view().props.userAgent).toBe(WEB_MODE_USER_AGENT);
    expect(view().props.userAgent).not.toContain('CoraFlowSignin/');
    expect(view().props.incognito).toBe(true);
    expect(view().props.sharedCookiesEnabled).toBe(false);
  });

  it('starts at the real portal address by default', () => {
    expect(webLoginUrl()).toBe(`${env.webBase}/login`);
    expect(webLogoutUrl()).toBe(`${env.webBase}/logout`);
  });

  it('keeps the portal inside the view and hands every other link to the phone', async () => {
    const openExternal = jest.fn(async () => true);
    await render(<WebModeScreen webBase="https://portal.test" openExternal={openExternal} />);
    const shouldLoad = view().props.onShouldStartLoadWithRequest as (request: { url: string; isTopFrame?: boolean }) => boolean;

    expect(shouldLoad({ url: 'https://portal.test/home' })).toBe(true);
    expect(shouldLoad({ url: 'https://portal.test/login?x=1' })).toBe(true);
    expect(openExternal).not.toHaveBeenCalled();

    expect(shouldLoad({ url: 'https://elsewhere.test/page' })).toBe(false);
    expect(shouldLoad({ url: 'tel:+9600000000' })).toBe(false);
    expect(shouldLoad({ url: 'https://portal.test.evil.test/x' })).toBe(false);
    expect(openExternal).toHaveBeenCalledTimes(3);

    // A frame inside a page is the page's business.
    expect(shouldLoad({ url: 'https://elsewhere.test/embed', isTopFrame: false })).toBe(true);
  });

  it('decideNavigation judges the origin exactly', () => {
    const base = 'https://portal.test';
    expect(decideNavigation('https://portal.test/a', base)).toBe('allow');
    expect(decideNavigation('HTTPS://PORTAL.TEST/a', base)).toBe('allow');
    expect(decideNavigation('about:blank', base)).toBe('allow');
    expect(decideNavigation('http://portal.test/a', base)).toBe('external');
    expect(decideNavigation('https://portal.test:8443/a', base)).toBe('external');
    expect(decideNavigation('mailto:a@b.test', base)).toBe('external');
  });

  it('shows a spinner while loading and says so when the website cannot be reached, with a way to try again', async () => {
    await render(<WebModeScreen webBase="https://portal.test" />);
    expect(screen.getByTestId('web-loading')).toBeTruthy();

    await act(async () => {
      view().props.onLoadEnd();
    });
    expect(screen.queryByTestId('web-loading')).toBeNull();

    await act(async () => {
      view().props.onError();
    });
    expect(screen.getByText("We couldn't load the website")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText("We couldn't load the website")).toBeNull();
  });

  it('"Sign out" asks first and does nothing when the person says no', async () => {
    (confirm as jest.Mock).mockResolvedValueOnce(false);
    await render(<WebModeScreen webBase="https://portal.test" />);
    await fireEvent.press(screen.getByTestId('web-sign-out'));
    await flush();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(view().props.source).toEqual({ uri: 'https://portal.test/login' });
  });

  it('"Sign out" ends a native session if there is one, and loads the portal logout page in a fresh view', async () => {
    (confirm as jest.Mock).mockResolvedValueOnce(true);
    useSessionStore.setState({ status: 'signedIn' });
    await render(<WebModeScreen webBase="https://portal.test" />);
    await fireEvent.press(screen.getByTestId('web-sign-out'));
    await flush();
    await flush();
    expect(mockSignOut).toHaveBeenCalledWith({ force: true });
    expect(view().props.source).toEqual({ uri: 'https://portal.test/logout' });
  });

  it('"Sign out" still ends the website session when there is no native session', async () => {
    (confirm as jest.Mock).mockResolvedValueOnce(true);
    useSessionStore.setState({ status: 'signedOut' });
    await render(<WebModeScreen webBase="https://portal.test" />);
    await fireEvent.press(screen.getByTestId('web-sign-out'));
    await flush();
    await flush();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(view().props.source).toEqual({ uri: 'https://portal.test/logout' });
  });

  it('the Sign out button is at least 44 pt high and labelled', async () => {
    await render(<WebModeScreen webBase="https://portal.test" />);
    const button = screen.getByTestId('web-sign-out');
    expect(button.props.accessibilityLabel).toBe('Sign out');
    const style = Array.isArray(button.props.style) ? Object.assign({}, ...button.props.style.flat(Infinity).filter(Boolean)) : button.props.style;
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });
});

describe('the not-found screen', () => {
  it('goes back to "/" (the gate) from its button', async () => {
    await render(<NotFoundScreen />);
    expect(screen.getByText("That page isn't available")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Home' }));
    expect(mockReplace).toHaveBeenCalledWith('/');
  });
});

describe('the tab placeholder', () => {
  it.each([
    ['home', 'Home'],
    ['feed', 'Feed'],
    ['inbox', 'Inbox'],
    ['me', 'Me'],
  ] as const)('the %s tab says it is coming soon', async (slot, title) => {
    await render(<TabPlaceholder slot={slot} />);
    expect(screen.getByText(PLACEHOLDER_TITLE)).toBeTruthy();
    expect(PLACEHOLDER_TITLE).toBe('Coming in this build soon');
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
  });
});
