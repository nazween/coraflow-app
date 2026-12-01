import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The Employees stack: no native header (every screen draws its own NavBar), on the page colour. */
export default function EmployeeLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
