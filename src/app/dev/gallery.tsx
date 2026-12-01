import { Redirect, useRouter } from 'expo-router';

/**
 * The dev gallery of every component (/dev/gallery). Thin route: it exists only in a development build. In a release
 * build (`__DEV__` false) it goes straight back to the home screen. The gallery screen is required inside the
 * `if (__DEV__)` block, so a release bundle (where Metro folds `__DEV__` to false and drops the block) leaves
 * GalleryScreen out. The `stories` files are another matter: most folders' indexes export theirs, so a screen that
 * imports from "@/ui" still brings those into a release bundle.
 */
export default function GalleryRoute() {
  const router = useRouter();
  if (__DEV__) {
    // Required here, inside the block, not imported at the top: see above.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { GalleryScreen } = require('@/features/gallery') as typeof import('@/features/gallery');
    return <GalleryScreen onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))} />;
  }
  return <Redirect href="/" />;
}
