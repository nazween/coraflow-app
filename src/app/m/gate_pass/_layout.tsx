import { Stack } from 'expo-router';

import { MODAL_DETAIL_SCREEN_OPTIONS } from '@/features/workflow';
import { useTheme } from '@/ui';

/**
 * The Gate pass stack: no native header (every screen draws its own bar), on the page colour. A pass opens as a full-screen
 * modal (the approvals detail of the mockup); the QR screen, opened from it, is a full-screen modal too; the new-pass form is a
 * plain screen of the stack.
 */
export default function GatePassLayout() {
  const { color } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="[id]/index" options={MODAL_DETAIL_SCREEN_OPTIONS} />
      {/* The codes open from the modal detail, so the stack shows them as a modal too; full screen is chosen on purpose. */}
      <Stack.Screen name="[id]/qr" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
    </Stack>
  );
}
