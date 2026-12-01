import { useLocalSearchParams } from 'expo-router';

import { routeId } from '@/modules/audit/work/routes';
import { IssueDetailScreen } from '@/modules/audit/work/screens/IssueDetailScreen';

/** /m/audit/issues/[id]: one issue. A link whose id is not a whole number opens id 0, which the server does not have. */
export default function IssueRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <IssueDetailScreen id={routeId(id) ?? 0} />;
}
