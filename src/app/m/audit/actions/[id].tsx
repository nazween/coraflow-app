import { useLocalSearchParams } from 'expo-router';

import { routeId } from '@/modules/audit/work/routes';
import { ActionDetailScreen } from '@/modules/audit/work/screens/ActionDetailScreen';

/** /m/audit/actions/[id]: one corrective action. A link whose id is not a whole number opens id 0, which the server does not have. */
export default function ActionRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <ActionDetailScreen id={routeId(id) ?? 0} />;
}
