import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/modules/fsms/board/hooks';
import { BoardScreen } from '@/modules/fsms/board/screens/BoardScreen';

/** /m/fsms: the food safety board; `?outlet=` opens it on that outlet when the person works there. The screen is in src/modules/fsms. */
export default function FsmsBoardRoute() {
  const { outlet } = useLocalSearchParams<{ outlet?: string | string[] }>();
  return <BoardScreen outlet={idParam(outlet)} />;
}
