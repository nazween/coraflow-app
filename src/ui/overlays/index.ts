/**
 * Overlays: the layers that float over a screen. Sheet and ActionSheet rise from the bottom, toast() shows a short
 * message with an optional Undo, confirm() asks a yes or no question, FloatingActionBar and TabBar float over the
 * content. SheetHost and ToastHost are mounted once at the root by the app shell; everything else works from any
 * screen. Messages and states for the screen itself (banners, skeletons, empty and error cards) are in ../feedback.
 */
export { SheetHost, type SheetHostProps } from './SheetHost';
export {
  DEFAULT_DETENTS,
  Sheet,
  normalizeSheet,
  useSheet,
  type SheetApi,
  type SheetDetent,
  type SheetOptions,
  type SheetProps,
} from './Sheet';
export { ActionSheet, type ActionSheetAction, type ActionSheetProps } from './ActionSheet';
export { confirm, type ConfirmOptions } from './confirm';
export { ToastHost, type ToastHostProps } from './ToastHost';
export {
  TOAST_DEFAULT_MS,
  UNDO_WINDOW_MS,
  toast,
  type ToastAction,
  type ToastDismissReason,
  type ToastHandle,
  type ToastOptions,
  type ToastTone,
} from './toast';
export { FloatingActionBar, type BarAction, type FloatingActionBarProps } from './FloatingActionBar';
export {
  TAB_ICONS,
  TabBar,
  TabBarView,
  activeIconFor,
  labelsFit,
  tabSpokenLabel,
  type TabBarProps,
  type TabBarTab,
  type TabBarViewProps,
} from './TabBar';
export { emitScrollToTop, onScrollToTop, useScrollToTopOnTabPress } from './tabBarEvents';
export {
  ACTION_BAR_BOTTOM,
  ACTION_BAR_SIDE,
  SHEET_GAP,
  TAB_BAR_HEIGHT,
  TAB_BAR_SIDE,
  tabBarBottom,
  tabBarClearance,
} from './metrics';
// The gallery entries, under names that cannot clash when a barrel re-exports every folder. The dev gallery also imports
// them by file, as it does the primitives': `import { stories } from '@/ui/overlays/stories'`.
export { stories as overlayStories } from './stories';
