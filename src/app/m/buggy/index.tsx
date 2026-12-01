import { useLocalSearchParams } from 'expo-router';

import { statusParamOf } from '@/modules/buggy/hooks';
import { RequestsScreen } from '@/modules/buggy/screens/RequestsScreen';

/** /m/buggy: the maintenance requests; `?status=pending` opens on that chip. The screen is in src/modules/buggy. */
export default function BuggyRoute() {
  const { status } = useLocalSearchParams<{ status?: string | string[] }>();
  return <RequestsScreen initialStatus={statusParamOf(status)} />;
}
