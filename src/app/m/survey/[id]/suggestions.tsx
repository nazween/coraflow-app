import { useLocalSearchParams } from 'expo-router';

import { SuggestionsScreen } from '@/modules/survey/screens/SuggestionsScreen';

/** /m/survey/<id>/suggestions: the free-text answers of one round. */
export default function SurveySuggestionsRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SuggestionsScreen id={Array.isArray(id) ? id[0] : id} />;
}
