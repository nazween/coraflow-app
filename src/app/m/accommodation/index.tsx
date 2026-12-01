import { useLocalSearchParams } from 'expo-router';

import { blockParam } from '@/modules/accommodation/navigation';
import { OverviewScreen } from '@/modules/accommodation/screens/OverviewScreen';

/** /m/accommodation: the staff housing manager; `?block=B` opens on that block. The screen is in src/modules/accommodation. */
export default function AccommodationRoute() {
  const { block } = useLocalSearchParams<{ block?: string | string[] }>();
  return <OverviewScreen initialBlock={blockParam(block)} />;
}
