import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/** Build-time facts about this app, read once from the Expo config (app.config.ts). */
export interface AppEnv {
  /** Base of the REST API, no trailing slash, for example https://portal.example.test/api/v1. */
  apiBase: string;
  /** Base of the portal website, no trailing slash. */
  webBase: string;
  /** Marketing version, for example 3.0.0. */
  appVersion: string;
  /**
   * iOS build number (CFBundleVersion) or Android version code, as text. Read from the installed binary
   * (expo-application) when it is known, so a build number that CI changes after prebuild is still reported
   * correctly; otherwise from the Expo config.
   */
  buildNumber: string;
  platform: 'ios' | 'android';
}

const DEFAULT_WEB_BASE = 'https://portal.coracoraresorts.com';
const DEFAULT_API_BASE = `${DEFAULT_WEB_BASE}/api/v1`;

interface ConstantsLike {
  expoConfig?: {
    version?: string;
    extra?: Record<string, unknown>;
    ios?: { buildNumber?: string };
    android?: { versionCode?: number };
  } | null;
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().replace(/\/+$/, '') : fallback;
}

interface NativeAppLike {
  nativeBuildVersion?: string | null;
}

/**
 * Pure reader, so that tests can pass a fake config. `os` is React Native's Platform.OS; `native` is what
 * expo-application reports for the installed binary.
 */
export function readEnv(constants: ConstantsLike, os: string, native: NativeAppLike = {}): AppEnv {
  const config = constants.expoConfig ?? undefined;
  const platform = os === 'ios' ? 'ios' : 'android';
  const fromConfig =
    platform === 'ios'
      ? (config?.ios?.buildNumber ?? '0')
      : String(config?.android?.versionCode ?? '0');
  const fromBinary = typeof native.nativeBuildVersion === 'string' ? native.nativeBuildVersion.trim() : '';
  const buildNumber = fromBinary !== '' ? fromBinary : fromConfig;
  return {
    apiBase: text(config?.extra?.apiBase, DEFAULT_API_BASE),
    webBase: text(config?.extra?.webBase, DEFAULT_WEB_BASE),
    appVersion: config?.version ?? '0.0.0',
    buildNumber,
    platform,
  };
}

export const env: AppEnv = readEnv(Constants as unknown as ConstantsLike, Platform.OS, {
  nativeBuildVersion: Application.nativeBuildVersion,
});
