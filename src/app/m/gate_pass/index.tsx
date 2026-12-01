import { useLocalSearchParams } from 'expo-router';

import { ListScreen } from '@/modules/gate_pass/screens/ListScreen';

/** /m/gate_pass: the gate passes (`?tab=approvals` opens on To approve). The screen is in src/modules/gate_pass. */
export default function GatePassIndexRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string | string[] }>();
  return <ListScreen tab={Array.isArray(tab) ? tab[0] : tab} />;
}
