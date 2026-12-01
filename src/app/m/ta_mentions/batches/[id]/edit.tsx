import { useLocalSearchParams } from 'expo-router';

import { EditBatchScreen } from '@/modules/ta_mentions/screens/EditBatchScreen';

/** /m/ta_mentions/batches/[id]/edit: the log form, filled from the batch, for its author or an Admin. */
export default function TaMentionsEditBatchRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditBatchScreen id={Array.isArray(id) ? id[0] : id} />;
}
