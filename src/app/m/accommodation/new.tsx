import { useLocalSearchParams } from 'expo-router';

import { blockParam } from '@/modules/accommodation/navigation';
import { NewRoomScreen } from '@/modules/accommodation/screens/NewRoomScreen';

/** /m/accommodation/new: add one room or a range; `?block=B` opens the form on that block. The screen is in src/modules/accommodation. */
export default function NewRoomRoute() {
  const { block } = useLocalSearchParams<{ block?: string | string[] }>();
  return <NewRoomScreen initialBlock={blockParam(block)} />;
}
