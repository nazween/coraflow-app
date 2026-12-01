import { useLocalSearchParams } from 'expo-router';

import { routeId } from '@/modules/audit/manage/routes';
import { SessionScreen } from '@/modules/audit/manage/screens/SessionScreen';

/** /m/audit/training/session/[id]. An id that is not a whole number opens as 0, which is not a session. */
export default function SessionRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <SessionScreen id={routeId(id) ?? 0} />;
}
