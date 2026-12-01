import { useLocalSearchParams } from 'expo-router';

import { OnBehalfScreen } from '@/modules/exit_pass/screens/OnBehalfScreen';

/** /m/exit_pass/on-behalf: a pass for other people. `?retry=<id>` reopens a request the server refused. */
export default function OnBehalfRoute() {
  const { retry } = useLocalSearchParams<{ retry?: string }>();
  return <OnBehalfScreen retryId={typeof retry === 'string' && retry !== '' ? retry : undefined} />;
}
