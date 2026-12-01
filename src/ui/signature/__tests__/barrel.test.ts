/**
 * The component barrel "@/ui": every component and helper of the folders is there, as the very same thing, with
 * nothing else beside it. A new export in a folder that the barrel does not pass on fails here.
 */
import * as ui from '@/ui';
import type {
  ActionSheetAction,
  ActionSheetProps,
  AvatarProps,
  AvatarSize,
  AvatarTone,
  BadgeProps,
  BannerAction,
  BannerProps,
  BannerTone,
  BarAction,
  ButtonProps,
  ButtonSize,
  ButtonVariant,
  CardProps,
  CheckRowProps,
  CheckboxMarkProps,
  CheckboxProps,
  ChipGroupProps,
  ChipOption,
  ChipProps,
  CodeStatus,
  ColorSchemeName,
  ConfirmOptions,
  ConnectionStatus,
  CountUpProps,
  EmptyStateProps,
  ErrorLike,
  ErrorStateProps,
  FieldProps,
  FloatingActionBarProps,
  ForbiddenStateProps,
  GaugeProps,
  GaugeTone,
  GlassButtonProps,
  GlassIconButtonProps,
  GlassProps,
  GlassTextButtonProps,
  GlassVariant,
  GroupProps,
  HapticKind,
  IconCircleProps,
  IconCircleSize,
  IconCircleTone,
  IconName,
  IconPaint,
  IconProps,
  IconShape,
  IconStroke,
  LinkButtonProps,
  MultiChipGroupProps,
  NavBarAction,
  NavBarProps,
  NavBarSlot,
  OfflineBannerProps,
  OtpBoxesProps,
  PhotoViewerProps,
  PillProps,
  PillTone,
  PinDotsProps,
  PinPadProps,
  PressableScaleProps,
  ProgressBarProps,
  QuickActionGridProps,
  QuickActionItem,
  QuickActionTileProps,
  RowProps,
  ScreenEdge,
  ScreenProps,
  ScreenScroll,
  SearchFieldProps,
  SectionAction,
  SectionProps,
  SegmentOption,
  SegmentedProps,
  SeparatorProps,
  SheetApi,
  SheetDetent,
  SheetHostProps,
  SheetOptions,
  SheetProps,
  SingleChipGroupProps,
  SkeletonLeading,
  SkeletonProps,
  SkeletonRowProps,
  SkyGreetingProps,
  SkyName,
  SkyProps,
  SkyState,
  SpinnerProps,
  StateAction,
  StateTone,
  StepperProps,
  Story,
  SwitchProps,
  TabBarProps,
  TabBarTab,
  TabBarViewProps,
  TextAreaProps,
  TextProps,
  TextTone,
  Theme,
  ThemeProviderProps,
  TileProps,
  ToastAction,
  ToastDismissReason,
  ToastHandle,
  ToastHostProps,
  ToastOptions,
  ToastTone,
  ViewerPhoto,
  WidgetGridProps,
  WidgetProps,
  WidgetState,
} from '@/ui';

import * as controls from '@/ui/controls';
import * as display from '@/ui/display';
import * as feedback from '@/ui/feedback';
import * as icon from '@/ui/Icon';
import * as layout from '@/ui/layout';
import * as media from '@/ui/media';
import * as overlays from '@/ui/overlays';
import * as primitives from '@/ui/primitives';
import * as signature from '@/ui/signature';
import * as theme from '@/ui/theme';

/** Every component and helper, by the folder it comes from: the names a screen imports from "@/ui". */
const NAMES = {
  primitives: ['Text', 'toneColor', 'Glass', 'PressableScale', 'PRESS_SCALE', 'Badge', 'badgeText', 'Button', 'Spinner'],
  Icon: ['Icon', 'iconStroke', 'DEFAULT_STROKE', 'ICON_GRID', 'iconNames', 'iconShapes', 'isIconName'],
  layout: [
    'Screen',
    'TAB_BAR_CLEARANCE',
    'useScreenScroll',
    'NAV_BAR_HEIGHT',
    'NAV_BAR_THRESHOLD',
    'NavBar',
    'Section',
    'Group',
    'Card',
    'Row',
    'rowHasLeading',
    'SEPARATOR_INSET',
    'Separator',
  ],
  display: ['IconCircle', 'Pill', 'Avatar', 'avatarToneFor', 'initialsOf'],
  controls: [
    'GlassButton',
    'LinkButton',
    'Field',
    'TextArea',
    'Segmented',
    'Switch',
    'SWITCH_HEIGHT',
    'SWITCH_WIDTH',
    'Chip',
    'ChipGroup',
    'Checkbox',
    'CheckboxMark',
    'CheckRow',
    'Stepper',
    'SearchField',
    'PinPad',
    'PIN_LENGTH',
    'PinDots',
    'OTP_LENGTH',
    'OtpBoxes',
  ],
  overlays: [
    'SheetHost',
    'DEFAULT_DETENTS',
    'Sheet',
    'normalizeSheet',
    'useSheet',
    'ActionSheet',
    'confirm',
    'ToastHost',
    'TOAST_DEFAULT_MS',
    'UNDO_WINDOW_MS',
    'toast',
    'FloatingActionBar',
    'TAB_ICONS',
    'TabBar',
    'TabBarView',
    'activeIconFor',
    'labelsFit',
    'tabSpokenLabel',
    'emitScrollToTop',
    'onScrollToTop',
    'useScrollToTopOnTabPress',
    'ACTION_BAR_BOTTOM',
    'ACTION_BAR_SIDE',
    'SHEET_GAP',
    'TAB_BAR_HEIGHT',
    'TAB_BAR_SIDE',
    'tabBarBottom',
    'tabBarClearance',
  ],
  feedback: [
    'Banner',
    'OfflineBanner',
    'offlineCopy',
    'Skeleton',
    'SkeletonRow',
    'EmptyState',
    'ErrorState',
    'GENERIC_ERROR_SENTENCE',
    'errorSentence',
    'ForbiddenState',
    'ProgressBar',
    'Spinner',
  ],
  signature: [
    'Sky',
    'SkyGreeting',
    'SkyText',
    'useSky',
    'SKY_BODY_OVERLAP',
    'greetingFor',
    'maldivesDateLabel',
    'CountUp',
    'formatCount',
    'GAUGE_TICK_HEIGHT',
    'GAUGE_TRACK_HEIGHT',
    'GAUGE_WARN_AT',
    'Gauge',
    'gaugeRatio',
    'gaugeTone',
    'WIDGET_ERROR_CAPTION',
    'WIDGET_ONE_COLUMN_FROM',
    'Widget',
    'WidgetGrid',
    'widgetLabel',
    'Tile',
    'matchRange',
    'QUICK_ACTION_MIN_HEIGHT',
    'QuickActionTile',
    'QUICK_ACTION_LIFT_MS',
    'QUICK_ACTION_LIFT_SCALE',
    'QUICK_ACTION_SETTLE_MS',
    'QuickActionGrid',
  ],
  media: [
    'PhotoViewer',
    'MARK_UP_LABEL',
    'PHOTO_LOAD_ERROR_TITLE',
    'PHOTO_RETRY_LABEL',
    'VIEWER_EXIT_MS',
    'CLOSE_PHOTO_LABEL',
    'OPENS_FULL_SCREEN',
    'openPhotoLabel',
    'photoName',
  ],
} as const;

/** The theme's provider and hooks, and haptics, which the barrel passes on. */
const THEME_NAMES = ['ThemeProvider', 'useTheme', 'useColorSchemeName', 'useSkyName', 'useFontFaces', 'haptic', 'setHapticsEnabled', 'isHapticsEnabled'] as const;

const FOLDERS: Record<keyof typeof NAMES, Record<string, unknown>> = {
  primitives,
  Icon: icon,
  layout,
  display,
  controls,
  overlays,
  feedback,
  signature,
  media,
};

const exported = ui as Record<string, unknown>;
const all = Object.values(NAMES).flat();

describe('@/ui', () => {
  it('has a name for every listed component and helper, and each one is defined', () => {
    for (const name of all) expect([name, typeof exported[name]]).not.toEqual([name, 'undefined']);
    // 'Spinner' is in two folders (the primitive and the feedback re-export), so the count has one repeat.
    expect(all.length).toBe(131);
  });

  describe.each(Object.keys(NAMES) as (keyof typeof NAMES)[])('%s', (folder) => {
    it('passes every export of its folder on, as the same thing', () => {
      const own = Object.keys(FOLDERS[folder]).filter((name) => !name.endsWith('Stories'));
      expect([...own].sort()).toEqual([...new Set(NAMES[folder])].sort());
      for (const name of own) expect(exported[name]).toBe(FOLDERS[folder][name]);
    });
  });

  it('passes the theme provider and hooks on', () => {
    for (const name of THEME_NAMES) {
      expect(typeof exported[name]).toBe('function');
      expect(exported[name]).toBe((theme as Record<string, unknown>)[name]);
    }
  });

  it('passes on the gallery entries the folders\' own indexes export, and leaves the primitives\' out', () => {
    // The primitives' entries stay out, as their folder index leaves them out; the gallery imports them by file.
    expect('primitivesStories' in exported).toBe(false);
    expect('stories' in exported).toBe(false);
    expect(exported.layoutStories).toBe(layout.layoutStories);
    expect(exported.displayStories).toBe(display.displayStories);
    expect(exported.controlsStories).toBe(controls.controlsStories);
    expect(exported.overlayStories).toBe(overlays.overlayStories);
    expect(exported.feedbackStories).toBe(feedback.feedbackStories);
    expect(exported.signatureStories).toBe(signature.signatureStories);
  });

  it('has nothing but those names', () => {
    const expected = new Set<string>([
      ...all,
      ...THEME_NAMES,
      'layoutStories',
      'displayStories',
      'controlsStories',
      'overlayStories',
      'feedbackStories',
      'signatureStories',
    ]);
    const extra = Object.keys(exported).filter((name) => name !== '__esModule' && !expected.has(name));
    expect(extra).toEqual([]);
  });

  it('does not export a name twice with different meanings: every name is one thing', () => {
    const seen = new Map<string, unknown>();
    for (const folder of Object.values(FOLDERS)) {
      for (const [name, value] of Object.entries(folder)) {
        if (name.endsWith('Stories')) continue;
        if (seen.has(name)) expect(seen.get(name)).toBe(value);
        seen.set(name, value);
      }
    }
  });

  it('is usable: a screen can build with it', () => {
    expect(typeof ui.Screen).toBe('function');
    expect(typeof ui.Widget).toBe('function');
    expect(typeof ui.useTheme).toBe('function');
    expect(typeof ui.toast).toBe('function');
    expect(typeof ui.confirm).toBe('function');
  });
});

describe('the types of "@/ui"', () => {
  it('can all be imported by name (checked by the compiler)', () => {
    // A type that the barrel did not pass on is a compile error on the import above. This line only keeps the names
    // in use, so that none of them is reported as unused.
    type Every = [
      ActionSheetAction, ActionSheetProps, AvatarProps, AvatarSize, AvatarTone, BadgeProps, BannerAction, BannerProps, BannerTone,
      BarAction, ButtonProps, ButtonSize, ButtonVariant, CardProps, CheckRowProps, CheckboxMarkProps, CheckboxProps, ChipGroupProps,
      ChipOption, ChipProps, CodeStatus, ColorSchemeName, ConfirmOptions, ConnectionStatus, CountUpProps, EmptyStateProps, ErrorLike,
      ErrorStateProps, FieldProps, FloatingActionBarProps, ForbiddenStateProps, GaugeProps, GaugeTone, GlassButtonProps,
      GlassIconButtonProps, GlassProps, GlassTextButtonProps, GlassVariant, GroupProps, HapticKind, IconCircleProps, IconCircleSize,
      IconCircleTone, IconName, IconPaint, IconProps, IconShape, IconStroke, LinkButtonProps, MultiChipGroupProps, NavBarAction,
      NavBarProps, NavBarSlot, OfflineBannerProps, OtpBoxesProps, PillProps, PillTone, PinDotsProps, PinPadProps, PressableScaleProps,
      ProgressBarProps, QuickActionGridProps, QuickActionItem, QuickActionTileProps, RowProps, ScreenEdge, ScreenProps, ScreenScroll,
      SearchFieldProps, SectionAction, SectionProps, SegmentOption, SegmentedProps, SeparatorProps, SheetApi, SheetDetent,
      SheetHostProps, SheetOptions, SheetProps, SingleChipGroupProps, SkeletonLeading, SkeletonProps, SkeletonRowProps,
      SkyGreetingProps, SkyName, SkyProps, SkyState, SpinnerProps, StateAction, StateTone, StepperProps, Story, SwitchProps,
      TabBarProps, TabBarTab, TabBarViewProps, TextAreaProps, TextProps, TextTone, Theme, ThemeProviderProps, TileProps, ToastAction,
      ToastDismissReason, ToastHandle, ToastHostProps, ToastOptions, ToastTone, WidgetGridProps, WidgetProps, WidgetState,
      PhotoViewerProps, ViewerPhoto,
    ];
    const probe: Every['length'] = 113;
    expect(probe).toBe(113);
  });
});
