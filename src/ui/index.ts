/**
 * The component barrel of the app: everything a screen builds with, from one import.
 *
 *   import { Screen, NavBar, Section, Card, Row, Button, Sheet, toast, Widget, useTheme } from '@/ui';
 *
 * It re-exports, folder by folder:
 *   - primitives: Text, Glass, PressableScale, Badge, Button, Spinner
 *   - Icon: the icon set
 *   - layout: Screen, NavBar, Section, Group, Card, Row, Separator
 *   - display: IconCircle, Pill, Avatar
 *   - controls: GlassButton, LinkButton, Field, TextArea, Segmented, Switch, Chip, ChipGroup, Checkbox, CheckRow, Stepper,
 *     SearchField, PinPad, PinDots, OtpBoxes
 *   - overlays: SheetHost, Sheet, ActionSheet, confirm, ToastHost, toast, FloatingActionBar, TabBar and the tab bar measures
 *   - feedback: Banner, OfflineBanner, Skeleton, SkeletonRow, EmptyState, ErrorState, ForbiddenState, ProgressBar
 *   - signature: Sky, CountUp, Gauge, Widget, Tile, QuickActionTile and QuickActionGrid
 *   - media: PhotoViewer (the full-screen photo viewer with pinch, double-tap zoom, paging and swipe down to close) and the labels
 *     of a photo that opens it
 *   - the theme hooks and provider (useTheme, useColorSchemeName, useSkyName, useFontFaces, ThemeProvider) and haptics
 * Colours, sizes and durations stay in "@/ui/theme" (the tokens), which a component reads through useTheme().
 *
 * Inside src/ui the components import each other by file, never through this barrel, so it adds no import cycle.
 * The dev gallery imports every folder's `stories` by file. The folders whose own index exports its gallery entries
 * (layoutStories, displayStories, controlsStories, overlayStories, feedbackStories, signatureStories) pass them on
 * through the `export *` lines below, so those story files do reach a release bundle that imports "@/ui" (Metro does
 * not drop unused exports). The primitives' entries are not added: like the primitives' own index, this barrel gives
 * only their `Story` type.
 */
export * from './primitives';
export * from './Icon';
export * from './layout';
export * from './display';
export * from './controls';
export * from './overlays';
// The feedback folder also re-exports the primitives' Spinner, which ./primitives above already passes on: listed by name
// so that it is exported once.
export {
  Banner,
  EmptyState,
  ErrorState,
  ForbiddenState,
  GENERIC_ERROR_SENTENCE,
  OfflineBanner,
  ProgressBar,
  Skeleton,
  SkeletonRow,
  errorSentence,
  feedbackStories,
  offlineCopy,
  type BannerAction,
  type BannerProps,
  type BannerTone,
  type ConnectionStatus,
  type EmptyStateProps,
  type ErrorLike,
  type ErrorStateProps,
  type ForbiddenStateProps,
  type OfflineBannerProps,
  type ProgressBarProps,
  type SkeletonLeading,
  type SkeletonProps,
  type SkeletonRowProps,
  type StateAction,
  type StateTone,
} from './feedback';
export * from './signature';
export * from './media';

// The theme: the provider and the hooks that read it, and haptic feedback. The tokens themselves are in "@/ui/theme".
export {
  ThemeProvider,
  haptic,
  isHapticsEnabled,
  setHapticsEnabled,
  useColorSchemeName,
  useFontFaces,
  useSkyName,
  useTheme,
  type ColorSchemeName,
  type HapticKind,
  type SkyName,
  type Theme,
  type ThemeProviderProps,
} from './theme';

// The shape of a gallery entry. The primitives' entries themselves stay out of the barrel, as their folder index leaves
// them out; the gallery imports them by file.
export type { Story } from './primitives/stories';
