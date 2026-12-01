import { useLocalSearchParams } from 'expo-router';

import { PosterScreen } from '@/modules/league/screens/PosterScreen';

/** /m/league/poster/<fixtures|knockout>: the poster to share. The screen is in src/modules/league. */
export default function LeaguePosterRoute() {
  const { type } = useLocalSearchParams<{ type: string }>();
  return <PosterScreen type={Array.isArray(type) ? type[0] : type} />;
}
