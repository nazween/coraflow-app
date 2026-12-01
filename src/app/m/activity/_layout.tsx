import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The Activities stack: no native header (every screen draws its own bar), on the page colour. */
export default function ActivityLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
