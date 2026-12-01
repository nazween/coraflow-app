import { Redirect } from 'expo-router';

import { HandoffProbe } from '@/features/probe/HandoffProbe';
import { isProbeEnabled } from '@/features/probe/flag';

/** Thin route. Without EXPO_PUBLIC_HANDOFF_PROBE=1 at build time the screen does not exist: it goes back to /. */
export default function ProbeRoute() {
  if (!isProbeEnabled()) return <Redirect href="/" />;
  return <HandoffProbe />;
}
