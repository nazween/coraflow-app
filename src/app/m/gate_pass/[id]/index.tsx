import { useLocalSearchParams } from 'expo-router';

import { DetailScreen } from '@/modules/gate_pass/screens/DetailScreen';

/** /m/gate_pass/{id}: one gate pass as a modal detail. The screen is in src/modules/gate_pass. */
export default function GatePassDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DetailScreen id={Array.isArray(id) ? id[0] : id} />;
}
