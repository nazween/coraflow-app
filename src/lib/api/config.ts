/**
 * Configuration of the API client. The shell calls configureApi() once at start-up with the build facts and the
 * token getter; tests call it with a fake fetch. Nothing here reads storage: the token and device id come from
 * getters that the caller supplies.
 */
import { fetch as rnFetch } from 'whatwg-fetch';

import type { ApiConfig, FetchLike } from './types';

type Stored = Partial<ApiConfig>;

let stored: Stored = {};

/** Sets or replaces parts of the configuration. Calls merge, so the shell may configure in steps. */
export function configureApi(partial: Partial<ApiConfig>): void {
  const next: Stored = { ...stored };
  for (const [key, value] of Object.entries(partial)) {
    if (value !== undefined) (next as Record<string, unknown>)[key] = value;
  }
  stored = next;
}

/** Forgets everything. For tests. */
export function resetApiConfig(): void {
  stored = {};
}

export interface ResolvedConfig {
  baseUrl: string;
  appVersion: string;
  buildNumber: string;
  platform: 'ios' | 'android';
}

/** The build facts, or an error that says what is missing. A call before configureApi() is a bug, not a network fault. */
export function getApiConfig(): ResolvedConfig {
  const { baseUrl, appVersion, buildNumber, platform } = stored;
  if (!baseUrl || !appVersion || !buildNumber || !platform) {
    throw new Error('The API client is not configured: call configureApi({ baseUrl, appVersion, buildNumber, platform }) first.');
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ''), appVersion, buildNumber, platform };
}

/** The current bearer from the configured getter. A getter that throws counts as signed out. */
export async function resolveToken(): Promise<string | null> {
  try {
    return (await stored.getToken?.()) ?? null;
  } catch {
    return null;
  }
}

/** The device id label from the configured getter, or null. */
export async function resolveDeviceId(): Promise<string | null> {
  try {
    const id = await stored.getDeviceId?.();
    return id ? id : null;
  } catch {
    return null;
  }
}

/** `CoraFlow/<version> (<ios|android>; build <n>) CoraFlowSignin/3` (plan section 5.3). */
export function buildUserAgent(): string {
  const { appVersion, platform, buildNumber } = getApiConfig();
  return `CoraFlow/${appVersion} (${platform}; build ${buildNumber}) CoraFlowSignin/3`;
}

/** The injected fetch, or the global one looked up now (so that a test may replace it later). */
export function getFetch(): FetchLike {
  if (stored.fetch) return stored.fetch;
  return ((url, init) => globalThis.fetch(url, init)) as FetchLike;
}

/**
 * The fetch for a multipart upload: the injected one, or React Native's own (whatwg-fetch over XMLHttpRequest).
 *
 * Expo SDK 57 replaces the global fetch with expo/fetch, and expo/fetch refuses a FormData part of the form
 * `{uri, name, type}` ("Unsupported FormDataPart implementation") before anything is sent. That is the form every
 * upload of the app uses (`appendFile`), so the throw looked like "no connection" and no photo ever left the phone.
 * React Native's XMLHttpRequest streams such a part from disk, as it always did.
 */
export function getUploadFetch(): FetchLike {
  if (stored.fetch) return stored.fetch;
  return ((url, init) => rnFetch(url, init)) as FetchLike;
}

export function getRandom(): () => number {
  return stored.random ?? Math.random;
}
