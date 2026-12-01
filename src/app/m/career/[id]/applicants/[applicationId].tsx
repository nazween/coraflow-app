import { useLocalSearchParams } from 'expo-router';

import { ApplicantScreen } from '@/modules/career/screens/ApplicantScreen';

export default function CareerApplicantRoute() {
  const { id, applicationId } = useLocalSearchParams<{ id: string; applicationId: string }>();
  return <ApplicantScreen jobId={Array.isArray(id) ? id[0] : id} applicationId={Array.isArray(applicationId) ? applicationId[0] : applicationId} />;
}
