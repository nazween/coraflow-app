import { LockScreen } from '@/features/shell/LockScreen';

/** /lock: Face ID or fingerprint to open the app. The session state puts the person here; no link can. */
export default function LockRoute() {
  return <LockScreen />;
}
