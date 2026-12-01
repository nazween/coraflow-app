import React, { useEffect, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  Card,
  Group,
  NavBar,
  Row,
  Screen,
  Section,
  Segmented,
  SheetHost,
  ThemeProvider,
  ToastHost,
  useTheme,
  type ColorSchemeName,
  type Story,
} from '@/ui';
import { stories as controlsStories } from '@/ui/controls/stories';
import { stories as displayStories } from '@/ui/display/stories';
import { stories as feedbackStories } from '@/ui/feedback/stories';
import { stories as layoutStories } from '@/ui/layout/stories';
import { hostsStore } from '@/ui/overlays/overlayStore';
import { stories as overlayStories } from '@/ui/overlays/stories';
import { stories as primitivesStories } from '@/ui/primitives/stories';
import { stories as signatureStories } from '@/ui/signature/stories';

export interface GalleryGroup {
  id: string;
  title: string;
  stories: readonly Story[];
}

/** Every stories array of src/ui, in the order the components are built: the building blocks first. */
export const GALLERY_GROUPS: readonly GalleryGroup[] = [
  { id: 'primitives', title: 'Primitives', stories: primitivesStories },
  { id: 'layout', title: 'Layout', stories: layoutStories },
  { id: 'display', title: 'Display', stories: displayStories },
  { id: 'controls', title: 'Controls', stories: controlsStories },
  { id: 'overlays', title: 'Overlays', stories: overlayStories },
  { id: 'feedback', title: 'Feedback', stories: feedbackStories },
  { id: 'signature', title: 'Signature', stories: signatureStories },
];

/** Looks a story up by its id ("controls-switch"). */
export function findStory(id: string | undefined): Story | undefined {
  if (id === undefined) return undefined;
  for (const group of GALLERY_GROUPS) {
    const found = group.stories.find((story) => story.id === id);
    if (found) return found;
  }
  return undefined;
}

export type GalleryAppearance = 'system' | ColorSchemeName;

const APPEARANCES = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

export interface GalleryScreenProps {
  /** How to start: the phone's setting, or light or dark. It can be changed on the screen. */
  appearance?: GalleryAppearance;
  /** A story to open at once, by id. */
  storyId?: string;
  /** Shows a Close button on the list; the route uses it to go back. */
  onClose?: () => void;
}

function AppearancePicker({ value, onChange }: { value: GalleryAppearance; onChange: (value: GalleryAppearance) => void }) {
  const { space } = useTheme();
  return (
    <View style={{ marginHorizontal: space.gutter, marginBottom: space.lg }}>
      <Segmented
        accessibilityLabel="Appearance"
        value={value}
        onChange={(next) => onChange(next as GalleryAppearance)}
        options={APPEARANCES}
        testID="gallery-appearance"
      />
    </View>
  );
}

function StoryList({ onOpen, onClose, appearance, onAppearance }: { onOpen: (story: Story) => void; onClose?: () => void; appearance: GalleryAppearance; onAppearance: (value: GalleryAppearance) => void }) {
  const total = useMemo(() => GALLERY_GROUPS.reduce((sum, group) => sum + group.stories.length, 0), []);
  return (
    <Screen
      testID="gallery-list"
      navBar={
        <NavBar
          title="Gallery"
          largeTitle
          subtitle={`${total} pieces, in light and dark`}
          leading={onClose ? { icon: 'chev-l', label: 'Close the gallery', onPress: onClose } : undefined}
        />
      }
    >
      <AppearancePicker value={appearance} onChange={onAppearance} />
      {GALLERY_GROUPS.map((group) => (
        <Group key={group.id}>
          <Section title={group.title} aside={`${group.stories.length}`}>
            <Card>
              {group.stories.map((story) => (
                <Row key={story.id} testID={`gallery-row-${story.id}`} title={story.title} onPress={() => onOpen(story)} />
              ))}
            </Card>
          </Section>
        </Group>
      ))}
    </Screen>
  );
}

function StoryView({ story, onBack, appearance, onAppearance }: { story: Story; onBack: () => void; appearance: GalleryAppearance; onAppearance: (value: GalleryAppearance) => void }) {
  const { space } = useTheme();
  // The Android back button goes back to the list, not out of the gallery.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);

  return (
    <Screen
      testID="gallery-story"
      navBar={<NavBar title={story.title} leading={{ icon: 'chev-l', label: 'Back to the gallery', onPress: onBack }} />}
      contentContainerStyle={{ paddingBottom: space.xxl }}
    >
      <AppearancePicker value={appearance} onChange={onAppearance} />
      <View testID="gallery-story-body" style={{ marginHorizontal: space.gutter }}>
        {story.render()}
      </View>
    </Screen>
  );
}

/**
 * Wraps the gallery in what a story may need and the app root has not given: the gesture root, and the sheet and toast
 * hosts (unless the app shell already mounted them: two hosts would draw every sheet twice).
 */
function Frame({ children }: { children: React.ReactNode }) {
  const [ownHosts] = useState(() => hostsStore.get().sheetHosts === 0);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {ownHosts ? (
        <SheetHost>
          <ToastHost bottomOffset={24}>{children}</ToastHost>
        </SheetHost>
      ) : (
        children
      )}
    </GestureHandlerRootView>
  );
}

function Gallery({ storyId, onClose, appearance, onAppearance }: GalleryScreenProps & { appearance: GalleryAppearance; onAppearance: (value: GalleryAppearance) => void }) {
  const [open, setOpen] = useState<Story | undefined>(() => findStory(storyId));
  const { color } = useTheme();
  const back = React.useCallback(() => setOpen(undefined), []);

  return (
    <View testID="gallery" style={{ flex: 1, backgroundColor: color.bg }}>
      {open ? (
        <StoryView key={open.id} story={open} onBack={back} appearance={appearance} onAppearance={onAppearance} />
      ) : (
        <StoryList onOpen={setOpen} onClose={onClose} appearance={appearance} onAppearance={onAppearance} />
      )}
    </View>
  );
}

/**
 * The dev gallery: every component of src/ui in one place, opened from a list, in the phone's appearance or forced
 * to light or dark. Each story is the one its folder ships (src/ui/<folder>/stories.tsx), so a new component appears
 * here once its folder lists it. Only the dev route shows it (see src/app/dev/gallery.tsx).
 */
export function GalleryScreen({ appearance: initial = 'system', storyId, onClose }: GalleryScreenProps) {
  const [appearance, setAppearance] = useState<GalleryAppearance>(initial);
  return (
    <ThemeProvider scheme={appearance === 'system' ? undefined : appearance}>
      <Frame>
        <Gallery storyId={storyId} onClose={onClose} appearance={appearance} onAppearance={setAppearance} />
      </Frame>
    </ThemeProvider>
  );
}
