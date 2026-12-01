import { useLocalSearchParams } from 'expo-router';

import { taskIdOf } from '@/modules/task/hooks';
import { TaskDetailScreen } from '@/modules/task/screens/TaskDetailScreen';

/** /m/task/[id]: one task. A parameter that is not a number is a missing task. */
export default function TaskDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TaskDetailScreen id={taskIdOf(id)} />;
}
