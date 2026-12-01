import { useLocalSearchParams } from 'expo-router';

import { ResultsScreen } from '@/modules/survey/screens/ResultsScreen';

/** /m/survey/<id>/results: the averages of one round. */
export default function SurveyResultsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ResultsScreen id={Array.isArray(id) ? id[0] : id} />;
}
