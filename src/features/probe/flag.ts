/**
 * The hand-off probe exists only in a build made with EXPO_PUBLIC_HANDOFF_PROBE=1. Metro replaces the
 * `process.env.EXPO_PUBLIC_*` reference below with its value when the bundle is built, so a normal build
 * carries a constant `false` here. A TestFlight build is a release build, so __DEV__ cannot be the gate.
 */
export function isProbeEnabled(): boolean {
  return process.env.EXPO_PUBLIC_HANDOFF_PROBE === '1';
}
