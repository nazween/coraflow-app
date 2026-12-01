/**
 * The launch hand-off (parity AUTH-12): staff stay signed in when the new app replaces the old wrapper.
 *
 *   useHandoff()            { status: 'idle' | 'running' | 'done', run(): Promise<'signed_in' | 'none'> }
 *   <HandoffHost />         mount once while booting; shows the hidden web view only while the hand-off loads its page
 *   runHandoffOnce()        the same as run(), for code outside React
 *
 * The shell awaits run() after the auth core booted without a session and before it shows the sign-in screen.
 * See README.md.
 */
export { HandoffHost, HandoffWebView, INJECTED_JAVASCRIPT } from './HandoffWebView';
export type { HandoffWebViewProps } from './HandoffWebView';
export { runHandoffOnce, useHandoff } from './useHandoff';
export type { UseHandoff } from './useHandoff';
export { HANDOFF_TIMEOUT_MS, runHandoff } from './runHandoff';
export type { HandoffDeps, HandoffResult } from './runHandoff';
export type { HandoffStatus } from './bridge';
