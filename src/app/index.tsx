import { GateIndex } from '@/features/shell/NavigationGate';

/** "/": a blank page while the boot gate decides, then the PIN or password screen for a signed-out phone. */
export default function IndexRoute() {
  return <GateIndex />;
}
