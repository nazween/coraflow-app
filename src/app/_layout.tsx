import { AppProviders } from '@/features/shell/providers';
import { RootNavigator } from '@/features/shell/NavigationGate';
import { holdSplash } from '@/features/shell/splash';
import { restoreAppearance, useAppearanceReady } from '@/ui/theme';

// The native splash screen stays up until the fonts have loaded and the boot gate has put the app on its first screen.
holdSplash();
// Read the person's Appearance choice (System, Light or Dark) now, so it is in force before anything is drawn.
void restoreAppearance();

/**
 * The root layout: the providers of the app and the navigator. Everything is in src/features/shell; this file stays thin
 * so that module tasks never need to touch it (a module adds src/modules/<id>/module.ts and its screens under src/app/m).
 *
 * Nothing is drawn until the stored Appearance choice has been read and handed to the phone (a few milliseconds, behind the
 * splash screen), so a person who chose Dark never sees a light screen first.
 */
export default function RootLayout() {
  const appearanceReady = useAppearanceReady();
  if (!appearanceReady) return null;
  return (
    <AppProviders>
      <RootNavigator />
    </AppProviders>
  );
}
