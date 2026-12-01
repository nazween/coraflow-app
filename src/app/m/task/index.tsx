import { useLocalSearchParams } from 'expo-router';

import { TasksScreen } from '@/modules/task/screens/TasksScreen';

/** /m/task: the task lists. `?tab=by_me` or `?tab=history` opens on another tab. The screen is in src/modules/task. */
export default function TaskRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <TasksScreen tab={typeof tab === 'string' ? tab : undefined} />;
}
