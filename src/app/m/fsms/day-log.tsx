import { useLocalSearchParams } from 'expo-router';

import { dayParam, idParam } from '@/modules/fsms/board/hooks';
import { DayLogScreen } from '@/modules/fsms/board/screens/DayLogScreen';

/** /m/fsms/day-log?outlet=&date=: every line of an outlet on a day. */
export default function FsmsDayLogRoute() {
  const { outlet, date } = useLocalSearchParams<{ outlet?: string | string[]; date?: string | string[] }>();
  return <DayLogScreen outlet={idParam(outlet)} date={dayParam(date)} />;
}
