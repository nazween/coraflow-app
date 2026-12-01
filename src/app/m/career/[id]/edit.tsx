import { useLocalSearchParams } from 'expo-router';

import { JobFormScreen } from '@/modules/career/screens/JobFormScreen';

export default function CareerEditJobRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobFormScreen id={Array.isArray(id) ? id[0] : id} />;
}
