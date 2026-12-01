import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The My Room stack: no native header (the screen draws its own bar), on the page colour. */
export default function MyRoomLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
