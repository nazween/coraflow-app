import { useLocalSearchParams } from 'expo-router';

import { passIdOf } from '@/modules/exit_pass/hooks';
import { PassDetailScreen } from '@/modules/exit_pass/screens/PassDetailScreen';

/** /m/exit_pass/[id]: one pass as a full-screen modal. A parameter that is not a number is a missing pass. */
export default function ExitPassDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PassDetailScreen id={passIdOf(id)} />;
}
