import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/**
 * The task stack: no native header (every screen draws its own bar) on the page colour. The task, the new-task form and the edit form
 * are ordinary screens of the stack, so confirm sheets, toasts and the people picker show over them.
 */
export default function TaskLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
