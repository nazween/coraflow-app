import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The accommodation stack: no native header (every screen draws its own bar), on the page colour. */
export default function AccommodationLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
