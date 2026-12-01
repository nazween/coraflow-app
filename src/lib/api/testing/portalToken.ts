/**
 * For tests of a picture on the portal: gives the API client a token (so that `authHeaders()` carries a bearer) and builds the
 * address the app must end up with for a path on the portal. Tests only: the app never imports it.
 *
 *   configureTestToken();                                              // signed in as someone, token "token-test"
 *   expect(image.props.source).toEqual({ uri: portalAddress('audit/photos/x.jpg'), headers: portalHeaders() });
 */
import { env } from '@/env';

import { configureApi, resetApiConfig } from '../config';

export const TEST_TOKEN = 'token-test';
export const TEST_AUTHORIZATION = `Bearer ${TEST_TOKEN}`;

/** Configures the client with a token (or with none, for a signed-out phone). Call `forgetTestToken()` in `afterEach`. */
export function configureTestToken(token: string | null = TEST_TOKEN): void {
  configureApi({
    baseUrl: env.apiBase,
    getToken: async () => token,
    getDeviceId: () => null,
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
  });
}

export function forgetTestToken(): void {
  resetApiConfig();
}

/** Where a path on the portal ends up: the website's base in front of it. */
export function portalAddress(path: string): string {
  return `${env.webBase}/${path.replace(/^\/+/, '')}`;
}

/** What a picture on the portal carries: the bearer, among the identity headers (the test does not care which). */
export function portalHeaders(): { Authorization: string } {
  return { Authorization: TEST_AUTHORIZATION };
}

/** A matcher for `source` of a picture on the portal: the absolute address, and headers that include the bearer. */
export function portalSource(path: string): { uri: string; headers: unknown } {
  return { uri: portalAddress(path), headers: expect.objectContaining(portalHeaders()) as unknown };
}

/**
 * Like `configureTestToken`, but the token is not given until `release()` is called, so a test can look at a picture in the moment
 * before its headers are known. Wrap `release()` in `act`.
 */
export function configureHeldToken(token: string | null = TEST_TOKEN): { release: () => void } {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  configureApi({
    baseUrl: env.apiBase,
    getToken: async () => {
      await gate;
      return token;
    },
    getDeviceId: () => null,
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
  });
  return { release: () => release() };
}
