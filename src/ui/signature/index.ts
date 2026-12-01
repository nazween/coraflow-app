/**
 * The signature pieces of Direction A "Lagoon Glass": the Home sky, count-up numerals, the limit gauge, the count
 * widgets of the Home and Admin screens, the launcher tile and the quick-action tiles with their drag-to-reorder.
 * Import from "@/ui" (the barrel) or by file. They build on the theme, the icons, the primitives and the layout and
 * feedback pieces. The dev gallery's stories are in ./stories and are exported here as `signatureStories`.
 */
export { Sky, SkyGreeting, SkyText, useSky, type SkyGreetingProps, type SkyProps, type SkyState } from './Sky';
export { SKY_BODY_OVERLAP, greetingFor, maldivesDateLabel } from './skyGeometry';
export { CountUp, formatCount, type CountUpProps } from './CountUp';
export {
  GAUGE_TICK_HEIGHT,
  GAUGE_TRACK_HEIGHT,
  GAUGE_WARN_AT,
  Gauge,
  gaugeRatio,
  gaugeTone,
  type GaugeProps,
  type GaugeTone,
} from './Gauge';
export {
  WIDGET_ERROR_CAPTION,
  WIDGET_ONE_COLUMN_FROM,
  Widget,
  WidgetGrid,
  widgetLabel,
  type WidgetGridProps,
  type WidgetProps,
  type WidgetState,
} from './Widget';
export { Tile, matchRange, type TileProps } from './Tile';
export { QUICK_ACTION_MIN_HEIGHT, QuickActionTile, type QuickActionTileProps } from './QuickActionTile';
export {
  QUICK_ACTION_LIFT_MS,
  QUICK_ACTION_LIFT_SCALE,
  QUICK_ACTION_SETTLE_MS,
  QuickActionGrid,
  type QuickActionGridProps,
  type QuickActionItem,
} from './QuickActionGrid';
export { stories as signatureStories } from './stories';
