import { useLocalSearchParams } from 'expo-router';

import { VisitEditorScreen } from '@/modules/hk/admin/screens/VisitEditorScreen';

/** /m/hk/admin/visit/[id]: the editor of one visit, with Reset service. */
export default function HousekeepingAdminVisitRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <VisitEditorScreen id={id} />;
}
