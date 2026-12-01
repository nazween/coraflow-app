/**
 * The Appearance choice: System, Light or Dark, picked by the person in the app (Me > Appearance).
 *
 * - The default is "system": nothing is stored and the app follows the phone exactly as before.
 * - A choice applies at once. It is handed to React Native's `Appearance.setColorScheme`, so the parts the phone draws
 *   (the keyboard, native pickers, the status bar, alerts) follow too, and it is also held here so that
 *   ThemeProvider can switch every screen in the same render without waiting for the phone's change event.
 * - It is stored on this phone only (key-value item `device.appearance`, a device-scoped name, so no sign-out or
 *   "End shift" wipe removes it) and never sent to the server. Choosing "system" again removes the item.
 * - `restoreAppearance()` reads it back once at launch. The root layout draws nothing until it has finished, so the
 *   first screen already has the right colours.
 *
 * React Native 0.86 names the "follow the phone" value 'unspecified' (older versions took null).
 */
import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

import { kv } from '@/lib/storage/kv';

import type { ColorSchemeName } from './color';

export const APPEARANCE_CHOICES = ['system', 'light', 'dark'] as const;
export type AppearanceChoice = (typeof APPEARANCE_CHOICES)[number];

/** What a screen shows for each choice. */
export const APPEARANCE_LABELS: Readonly<Record<AppearanceChoice, string>> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

/** The key-value item. A `device.` name is kept by every sign-out and wipe (see src/lib/storage/kv.ts). */
export const APPEARANCE_KEY = 'device.appearance';

/** If the stored choice cannot be read within this time, the app starts on "system" instead of staying blank. */
export const APPEARANCE_RESTORE_LIMIT_MS = 2000;

export function isAppearanceChoice(value: unknown): value is AppearanceChoice {
  return typeof value === 'string' && (APPEARANCE_CHOICES as readonly string[]).includes(value);
}

/** The colour scheme a choice gives, given what the phone itself reports. Anything but 'dark' from the phone is light. */
export function resolveScheme(choice: AppearanceChoice, system: string | null | undefined): ColorSchemeName {
  if (choice === 'light' || choice === 'dark') return choice;
  return system === 'dark' ? 'dark' : 'light';
}

// ---------------------------------------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------------------------------------

let current: AppearanceChoice = 'system';
let ready = false;
/** The person chose before the stored value had been read: the choice stays and the late read is dropped. */
let chosen = false;
let restoring: Promise<AppearanceChoice> | null = null;
/** Bumped by resetAppearanceForTests, so a read that was still out from before the reset cannot land afterwards. */
let generation = 0;
/** Writes run one after the other, so two quick taps always leave the last choice stored. Never rejects. */
let writes: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The choice now in force. */
export function getAppearance(): AppearanceChoice {
  return current;
}

/** True once the stored choice has been read (or the person has chosen). */
export function isAppearanceReady(): boolean {
  return ready;
}

/** The choice now in force, kept up to date. */
export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(subscribe, getAppearance, getAppearance);
}

/** False until the stored choice has been read at launch. The root layout draws nothing before it is true. */
export function useAppearanceReady(): boolean {
  return useSyncExternalStore(subscribe, isAppearanceReady, isAppearanceReady);
}

// ---------------------------------------------------------------------------------------------------------
// The phone
// ---------------------------------------------------------------------------------------------------------

/** Hands the choice to the phone. A phone that has no such setting keeps following the system; ThemeProvider still obeys the choice. */
function applyToPhone(choice: AppearanceChoice): void {
  try {
    Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice);
  } catch {
    // Never let a native hiccup break the tap or the launch.
  }
}

// ---------------------------------------------------------------------------------------------------------
// Launch and change
// ---------------------------------------------------------------------------------------------------------

function readWithin<T>(read: Promise<T>, limitMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), limitMs);
  });
  return Promise.race([read, limit]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Reads the stored choice once and puts it in force: in the store, and on the phone when it is Light or Dark (with
 * "system" nothing is handed to the phone, so a normal launch is exactly as it was before this setting existed).
 * Calls share one read. It never rejects: an unreadable, unknown or missing value means "system".
 */
export function restoreAppearance(): Promise<AppearanceChoice> {
  if (restoring) return restoring;
  const mine = generation;
  restoring = (async () => {
    let stored: unknown = null;
    try {
      stored = await readWithin(kv.get<unknown>(APPEARANCE_KEY), APPEARANCE_RESTORE_LIMIT_MS);
    } catch {
      stored = null;
    }
    if (mine !== generation) return current;
    if (!chosen) {
      current = isAppearanceChoice(stored) ? stored : 'system';
      if (current !== 'system') applyToPhone(current);
    }
    ready = true;
    emit();
    return current;
  })();
  return restoring;
}

function persist(choice: AppearanceChoice): Promise<boolean> {
  const write = writes
    .then(() => kv.set(APPEARANCE_KEY, choice === 'system' ? undefined : choice))
    .then(
      () => true,
      () => false,
    );
  writes = write;
  return write;
}

/**
 * Puts a choice in force at once (every screen and the phone's own parts switch), then stores it. Resolves to true
 * when the choice was stored and false when the phone's storage refused it: the choice then holds until the app is
 * closed. Choosing "system" removes the stored item and hands 'unspecified' to the phone, which clears the override.
 */
export function setAppearance(choice: AppearanceChoice): Promise<boolean> {
  if (!isAppearanceChoice(choice)) return Promise.resolve(false);
  chosen = true;
  const wasReady = ready;
  const changed = choice !== current;
  current = choice;
  ready = true;
  applyToPhone(choice);
  if (changed || !wasReady) emit();
  return persist(choice);
}

/** For tests: back to the state of a fresh launch. Does not touch the phone or the stored item. */
export function resetAppearanceForTests(): void {
  current = 'system';
  ready = false;
  chosen = false;
  restoring = null;
  generation += 1;
  writes = Promise.resolve();
  emit();
}
