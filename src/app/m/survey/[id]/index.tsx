import { useLocalSearchParams } from 'expo-router';

import { RoundScreen } from '@/modules/survey/screens/RoundScreen';

/** /m/survey/<id>: one round. */
export default function SurveyRoundRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RoundScreen id={Array.isArray(id) ? id[0] : id} />;
}
