import { useLocalSearchParams } from 'expo-router';

import { routeId } from '@/modules/audit/work/routes';
import { InvestigationDetailScreen } from '@/modules/audit/work/screens/InvestigationDetailScreen';

/** /m/audit/investigations/[id]: one investigation. A link whose id is not a whole number opens id 0, which the server does not have. */
export default function InvestigationRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <InvestigationDetailScreen id={routeId(id) ?? 0} />;
}
