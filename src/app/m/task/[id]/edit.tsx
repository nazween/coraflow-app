import { useLocalSearchParams } from 'expo-router';

import { taskIdOf } from '@/modules/task/hooks';
import { EditTaskScreen } from '@/modules/task/screens/TaskFormScreen';

/** /m/task/[id]/edit: change a task you gave out. */
export default function EditTaskRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditTaskScreen id={taskIdOf(id)} />;
}
