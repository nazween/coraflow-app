import { useLocalSearchParams } from 'expo-router';

import { BatchScreen } from '@/modules/ta_mentions/screens/BatchScreen';

/** /m/ta_mentions/batches/[id]: one batch with its ranked entries, and Edit and Delete for who may change it. */
export default function TaMentionsBatchRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BatchScreen id={Array.isArray(id) ? id[0] : id} />;
}
