import { useLocalSearchParams } from 'expo-router';

import { TaskFormScreen } from '@/modules/task/screens/TaskFormScreen';

/** /m/task/new: a new task. `?retry=<id>` reopens a task the server refused. */
export default function NewTaskRoute() {
  const { retry } = useLocalSearchParams<{ retry?: string }>();
  return <TaskFormScreen retryId={typeof retry === 'string' && retry !== '' ? retry : undefined} />;
}
