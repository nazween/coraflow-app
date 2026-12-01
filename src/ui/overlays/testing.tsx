/**
 * Helpers for the tests of this folder, and for any screen test that opens a sheet, a confirm() or a toast: render with
 * the two hosts mounted, and reset the stores between tests.
 */
import React from 'react';
import { act, render } from '@testing-library/react-native';

import { themed, type ThemedOptions } from '@/ui/primitives/testing';

import { SheetHost } from './SheetHost';
import { resetOverlays } from './overlayStore';
import { ToastHost } from './ToastHost';
import { resetToasts } from './toast';

export interface HostOptions extends ThemedOptions {
  /** Wrap the UI in the SheetHost (the way the app shell does) instead of putting the host beside it. */
  wrap?: boolean;
}

/** The UI with a SheetHost and a ToastHost, inside the forced-setting ThemeProvider. */
export function withHosts(ui: React.ReactElement | null, { wrap = false, ...theme }: HostOptions = {}) {
  return themed(
    <>
      {wrap ? <SheetHost>{ui}</SheetHost> : <>{ui}<SheetHost /></>}
      <ToastHost />
    </>,
    theme,
  );
}

export function renderWithHosts(ui: React.ReactElement | null, options?: HostOptions) {
  return render(withHosts(ui, options));
}

/** Forgets every open sheet, toast and timer. Call it in afterEach. */
export function resetAllOverlays(): void {
  resetOverlays();
  resetToasts();
}

/** Lets timers, microtasks and React updates run for `ms` of fake time. */
export function advance(ms: number) {
  return act(async () => {
    jest.advanceTimersByTime(ms);
  });
}
