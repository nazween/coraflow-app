import { useLocalSearchParams } from 'expo-router';

import { ApplicantsScreen } from '@/modules/career/screens/ApplicantsScreen';

export default function CareerApplicantsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ApplicantsScreen jobId={Array.isArray(id) ? id[0] : id} />;
}
