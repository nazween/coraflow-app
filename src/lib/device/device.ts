import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';

import { env } from '@/env';
import { kv } from '@/lib/storage/kv';

/** The "device" object the sign-in calls send (plan 9.2 and the F-BE-02 DeviceInfo rules). */
export interface DeviceInfo {
  /** Random id of this install, see getDeviceId(). A label, never a credential. */
  id: string;
  /** Model of the phone, at most 80 characters. */
  name: string;
  platform: 'ios' | 'android';
  /** Version of the installed app, at most 20 characters. */
  app_version: string;
  /** Version of the phone's operating system, at most 20 characters, or null when it is not known. */
  os_version: string | null;
}

/** Key-value name of the id. It is a device-scoped key (see kv.ts), so a sign-out keeps it. */
const DEVICE_ID_KEY = 'deviceId';

/** What the server accepts as device.id: letters, digits, "_" and "-", at most 64 characters. */
const SERVER_ID_RULE = /^[A-Za-z0-9_-]{1,64}$/;

// If the key-value store could not be written, the id handed out is kept here, so that it stays the same for the
// rest of this run and is the one that gets written once storage works again.
let unsavedId: string | null = null;

// Calls that start while the first one is still reading or writing share its answer.
let inFlight: Promise<string> | null = null;

async function loadDeviceId(): Promise<string> {
  const existing = await kv.get<unknown>(DEVICE_ID_KEY);
  if (typeof existing === 'string' && SERVER_ID_RULE.test(existing)) return existing;

  const id = unsavedId ?? Crypto.randomUUID();
  try {
    await kv.set(DEVICE_ID_KEY, id);
    unsavedId = null;
  } catch {
    unsavedId = id;
  }
  return id;
}

/**
 * The stable random id of this install: a uuid created on first use and kept in the key-value store. It
 * survives sign-out and wipes. It is a label for the server's device list, never a credential: nothing is
 * authorised by knowing it.
 */
export function getDeviceId(): Promise<string> {
  if (inFlight === null) {
    inFlight = loadDeviceId().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/** Plain text of at most `max` characters, or null when there is nothing usable. */
function clip(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, max).trim();
  return text === '' ? null : text;
}

/** What the phone and the build say about themselves. Any of the texts can be missing. */
export interface DeviceFacts {
  id: string;
  platform: 'ios' | 'android';
  /** expo-device modelName, for example "iPhone 15". */
  modelName?: string | null;
  /** expo-device brand, the maker. */
  brand?: string | null;
  /** expo-device osVersion. */
  osVersion?: string | null;
  /** expo-application nativeApplicationVersion: the version of the installed binary. */
  nativeAppVersion?: string | null;
  /** The version in the Expo config (src/env.ts), used when the binary does not say. */
  configAppVersion?: string | null;
}

/**
 * Pure part of getDeviceInfo, so that tests can pass plain facts. The name is the phone's model, not the name
 * its owner gave it ("Someone's iPhone" is personal and not needed); it falls back to the maker, then to a plain
 * word. Every text is cut to the length the server accepts.
 */
export function buildDeviceInfo(facts: DeviceFacts): DeviceInfo {
  return {
    id: facts.id,
    name: clip(facts.modelName, 80) ?? clip(facts.brand, 80) ?? 'Phone',
    platform: facts.platform,
    app_version: clip(facts.nativeAppVersion, 20) ?? clip(facts.configAppVersion, 20) ?? '0.0.0',
    os_version: clip(facts.osVersion, 20),
  };
}

/** {id, name, platform, app_version, os_version} for the sign-in "device" object. */
export async function getDeviceInfo(): Promise<DeviceInfo> {
  return buildDeviceInfo({
    id: await getDeviceId(),
    platform: env.platform,
    modelName: Device.modelName,
    brand: Device.brand,
    osVersion: Device.osVersion,
    nativeAppVersion: Application.nativeApplicationVersion,
    configAppVersion: env.appVersion,
  });
}
