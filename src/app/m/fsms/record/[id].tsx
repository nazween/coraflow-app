import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/modules/fsms/board/hooks';
import { RecordScreen } from '@/modules/fsms/board/screens/RecordScreen';

/** /m/fsms/record/:id: one record with its lines and history. A parameter that is not a number opens no record. */
export default function FsmsRecordRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  return <RecordScreen id={idParam(id)} />;
}
