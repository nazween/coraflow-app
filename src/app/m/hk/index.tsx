import { useLocalSearchParams } from 'expo-router';

import { HkEntryScreen } from '@/modules/hk/rooms/HkEntryScreen';

/**
 * /m/hk: housekeeping. The screen is a router by capability (an admin goes on to /m/hk/admin, a Minibar attendant to /m/hk/minibar,
 * a room attendant sees My rooms). `?remind=morning|evening` is a log reminder opened from a push or a link.
 */
export default function HousekeepingRoute() {
  const { remind } = useLocalSearchParams<{ remind?: string }>();
  return <HkEntryScreen remind={typeof remind === 'string' ? remind : undefined} />;
}
