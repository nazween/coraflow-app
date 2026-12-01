import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The service charge stack: no native header (every screen draws its own bar), on the page colour. */
export default function ServiceChargeLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
