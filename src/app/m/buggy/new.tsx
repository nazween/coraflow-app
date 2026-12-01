import { useLocalSearchParams } from 'expo-router';

import { NewRequestScreen } from '@/modules/buggy/screens/NewRequestScreen';

/** /m/buggy/new: ask for maintenance; `?retry=<outbox entry id>` reopens a request the server refused. The screen is in src/modules/buggy. */
export default function NewBuggyRequestRoute() {
  const { retry } = useLocalSearchParams<{ retry?: string | string[] }>();
  return <NewRequestScreen retryId={Array.isArray(retry) ? retry[0] : retry} />;
}
