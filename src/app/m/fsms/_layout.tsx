import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/**
 * The food safety stack: no native header (every screen draws its own bar) on the page colour. The board, a record, the day log
 * and the month sheet are screens of this stack; the reports and settings screens of the second task join it.
 */
export default function FsmsLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
