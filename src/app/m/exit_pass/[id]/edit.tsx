import { useLocalSearchParams } from 'expo-router';

import { passIdOf } from '@/modules/exit_pass/hooks';
import { EditPassScreen } from '@/modules/exit_pass/screens/PassFormScreen';

/** /m/exit_pass/[id]/edit: change a pass while it waits for the head of department. */
export default function EditExitPassRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditPassScreen id={passIdOf(id)} />;
}
