import { useLocalSearchParams } from 'expo-router';

import { requestIdOf } from '@/modules/buggy/hooks';
import { RequestDetailScreen } from '@/modules/buggy/screens/RequestDetailScreen';

/** /m/buggy/<id>: one request, with its progress line, Cancel and (for the maintenance team) the manager's update. */
export default function BuggyRequestRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RequestDetailScreen id={requestIdOf(id)} />;
}
