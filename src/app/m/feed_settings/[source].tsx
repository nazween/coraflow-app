import { useLocalSearchParams } from 'expo-router';

import { SourceScreen } from '@/modules/feed_settings/screens/SourceScreen';

/** /m/feed_settings/<source>: tripadvisor, plyx, booking, google-places, imgbb, or cards. Any other name is "not found". */
export default function SourceRoute() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  return <SourceScreen slug={Array.isArray(source) ? source[0] : source} />;
}
