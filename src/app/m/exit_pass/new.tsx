import { useLocalSearchParams } from 'expo-router';

import { PassFormScreen } from '@/modules/exit_pass/screens/PassFormScreen';

/** /m/exit_pass/new: a new pass, or the open pass for editing. `?retry=<id>` reopens a request the server refused. */
export default function NewExitPassRoute() {
  const { retry } = useLocalSearchParams<{ retry?: string }>();
  return <PassFormScreen retryId={typeof retry === 'string' && retry !== '' ? retry : undefined} />;
}
