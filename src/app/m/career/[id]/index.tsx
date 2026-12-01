import { useLocalSearchParams } from 'expo-router';

import { JobScreen } from '@/modules/career/screens/JobScreen';

export default function CareerJobRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <JobScreen id={Array.isArray(id) ? id[0] : id} />;
}
