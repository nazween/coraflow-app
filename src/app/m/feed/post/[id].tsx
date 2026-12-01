import { useLocalSearchParams } from 'expo-router';

import { PostDetailScreen } from '@/modules/feed/screens/PostDetailScreen';

/** /m/feed/post/<id>: one staff post, the target of a push tap. The screen is in src/modules/feed. */
export default function FeedPostRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PostDetailScreen id={Array.isArray(id) ? id[0] : id} />;
}
