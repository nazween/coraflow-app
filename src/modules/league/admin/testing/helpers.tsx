/**
 * Helpers shared by the editor's flow tests: render a screen as an editor, read the toast, and a few presses. Tests only.
 */
import type React from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderWithApp, type FakeServer } from '@/testing';
import { toastStore } from '@/ui/overlays/toast';

import manifest from '../../module';
import { EDITOR_CAPS } from '../../testing/fixtures';

// The app saves the league on disk; one test's saved state would reach the next. These tests run with it left out.
export const testManifest = { ...manifest, persist: false };

export async function renderEditor(ui: React.ReactElement, server: FakeServer, options: { caps?: string[]; offline?: boolean } = {}) {
  return renderWithApp(ui, {
    session: 'admin',
    caps: options.caps ?? EDITOR_CAPS,
    server,
    manifests: [testManifest],
    offline: options.offline,
  });
}

/** The words of the toast on screen now, or null. */
export const toastText = (): string | null => toastStore.get().current?.message ?? null;

/** The number a Stepper shows. */
export function stepperValue(testID: string): string {
  const text = within(screen.getByTestId(testID)).getByTestId('stepper-value').props.children;
  return String(Array.isArray(text) ? text.join('') : text);
}

/** Presses "One more ..." or "One less ..." of a Stepper `times` times. */
export async function stepBy(testID: string, direction: 'more' | 'less', noun: string, times = 1) {
  for (let i = 0; i < times; i += 1) {
    await fireEvent.press(within(screen.getByTestId(testID)).getByRole('button', { name: `One ${direction} ${noun}` }));
  }
}

export const disabledOf = (testID: string): boolean => Boolean(screen.getByTestId(testID).props.accessibilityState?.disabled);
