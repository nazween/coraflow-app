import { useLocalSearchParams } from 'expo-router';

import { RunnerScreen } from '@/modules/audit/runner/screens/RunnerScreen';

/**
 * /m/audit/run/[id]: the inspection runner. The screen is in src/modules/audit/runner (task C-APP-AUD-02). An id that is not
 * a whole number never opens an inspection: the screen says that it does not exist.
 */
export default function AuditRunRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const parsed = typeof id === 'string' && /^[1-9]\d*$/.test(id) ? Number(id) : Number.NaN;
  return <RunnerScreen inspectionId={Number.isSafeInteger(parsed) ? parsed : 0} />;
}
