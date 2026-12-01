/**
 * The icons of Direction A "Lagoon Glass": every symbol of the approved mockup's sprite
 * (design/mockups/a-lagoon-glass/index.html, the <symbol id="i-..."> block), 90 in all, on the mockup's 24 x 24 grid.
 * The 29 launcher icons are among them: wifi, exit, gate, buggy, map, ticket, sparkle, cal, board, bed, book, coins,
 * menu, hk, clip, shield, boat, building, tasks, calcheck, people, briefcase, chart, starbubble, trophy, idcard,
 * gear, lock and history.
 *
 * The names are the mockup's ids without the "i-" prefix ("chev-r", "check-circle", "home-f"); a name ending in
 * "-f" is the filled twin used for the selected tab. The path data is copied character for character; icons.test.ts
 * reads the mockup and fails if a path, a shape or a name drifts from it.
 *
 * Painting follows the mockup's "svg.i" rule: no fill, round caps and joins, and a stroke of the icon colour at the
 * icon's stroke width (1.75 by default). A shape lists only what differs from that rule:
 *  - fill: 'ink' fills the shape with the icon colour (the "-f" icons, dots, the Apple mark).
 *  - stroke: 'none' draws no outline; 'cutout' draws it in the cut-out colour, the surface the icon sits on (the
 *    white lines inside a filled "-f" icon and the white cross of "x-circle").
 *  - fill as a hex colour is a fixed brand colour (the four of the Google mark).
 *  - strokeWidth overrides the icon's stroke width for that shape; dash is a stroke-dasharray.
 */

/** A paint: the icon colour, the cut-out colour, nothing, or a fixed hex colour. */
export type IconPaint = 'ink' | 'cutout' | 'none' | `#${string}`;

interface ShapeStyle {
  /** Absent = no fill. */
  fill?: IconPaint;
  /** Absent = the icon colour. */
  stroke?: IconPaint;
  /** In grid units. Absent = the icon's stroke width. */
  strokeWidth?: number;
  /** A stroke-dasharray such as "3 3.2". */
  dash?: string;
}

export type IconShape = ShapeStyle &
  (
    | { type: 'path'; d: string }
    | { type: 'circle'; cx: number; cy: number; r: number }
    | { type: 'rect'; x: number; y: number; width: number; height: number; rx: number }
    | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  );

/** The side of the grid every icon is drawn on. */
export const ICON_GRID = 24;

/** The mockup's default stroke width ("svg.i{stroke-width:1.75}"). */
export const DEFAULT_STROKE = 1.75;

export const iconShapes = {
  home: [
    { type: 'path', d: 'M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.25v-5.75h-5.5v5.75H5A1.5 1.5 0 0 1 3.5 19z' },
  ],
  'home-f': [
    { type: 'path', d: 'M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.25v-5.75h-5.5v5.75H5A1.5 1.5 0 0 1 3.5 19z', fill: 'ink' },
  ],
  feed: [
    { type: 'path', d: 'M6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5v-8A2.5 2.5 0 0 1 6.5 4z' },
    { type: 'path', d: 'M8 9h8M8 12.5h5' },
  ],
  'feed-f': [
    { type: 'path', d: 'M6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5v-8A2.5 2.5 0 0 1 6.5 4z', fill: 'ink' },
    { type: 'path', d: 'M8 9h8M8 12.5h5', stroke: 'cutout' },
  ],
  apps: [
    { type: 'rect', x: 3.5, y: 3.5, width: 7, height: 7, rx: 2 },
    { type: 'rect', x: 13.5, y: 3.5, width: 7, height: 7, rx: 2 },
    { type: 'rect', x: 3.5, y: 13.5, width: 7, height: 7, rx: 2 },
    { type: 'rect', x: 13.5, y: 13.5, width: 7, height: 7, rx: 2 },
  ],
  'apps-f': [
    { type: 'rect', x: 3.5, y: 3.5, width: 7, height: 7, rx: 2, fill: 'ink' },
    { type: 'rect', x: 13.5, y: 3.5, width: 7, height: 7, rx: 2, fill: 'ink' },
    { type: 'rect', x: 3.5, y: 13.5, width: 7, height: 7, rx: 2, fill: 'ink' },
    { type: 'rect', x: 13.5, y: 13.5, width: 7, height: 7, rx: 2, fill: 'ink' },
  ],
  inbox: [
    { type: 'path', d: 'M3.5 13.5 6 6.1A2 2 0 0 1 7.9 4.6h8.2A2 2 0 0 1 18 6.1l2.5 7.4V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z' },
    { type: 'path', d: 'M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5' },
  ],
  'inbox-f': [
    { type: 'path', d: 'M3.5 13.5 6 6.1A2 2 0 0 1 7.9 4.6h8.2A2 2 0 0 1 18 6.1l2.5 7.4V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z', fill: 'ink' },
    { type: 'path', d: 'M4.2 13.5H8l1.5 2.5h5l1.5-2.5h3.8', stroke: 'cutout' },
  ],
  me: [
    { type: 'circle', cx: 12, cy: 8, r: 4 },
    { type: 'path', d: 'M4.5 20c.9-3.6 3.9-5.8 7.5-5.8s6.6 2.2 7.5 5.8' },
  ],
  'me-f': [
    { type: 'circle', cx: 12, cy: 8, r: 4, fill: 'ink' },
    { type: 'path', d: 'M4.5 20c.9-3.6 3.9-5.8 7.5-5.8s6.6 2.2 7.5 5.8z', fill: 'ink' },
  ],
  bell: [
    { type: 'path', d: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z' },
    { type: 'path', d: 'M10 20.5a2 2 0 0 0 4 0' },
  ],
  'chev-r': [
    { type: 'path', d: 'm9 5 7 7-7 7' },
  ],
  'chev-l': [
    { type: 'path', d: 'm15 5-7 7 7 7' },
  ],
  search: [
    { type: 'circle', cx: 10.5, cy: 10.5, r: 6.5 },
    { type: 'path', d: 'm15.5 15.5 5 5' },
  ],
  x: [
    { type: 'path', d: 'M6 6l12 12M18 6 6 18' },
  ],
  'x-circle': [
    { type: 'circle', cx: 12, cy: 12, r: 9, fill: 'ink', stroke: 'none' },
    { type: 'path', d: 'M9 9l6 6M15 9l-6 6', stroke: 'cutout', strokeWidth: 2 },
  ],
  check: [
    { type: 'path', d: 'm4.5 12.5 5 5 10-11' },
  ],
  'check-circle': [
    { type: 'circle', cx: 12, cy: 12, r: 8.5 },
    { type: 'path', d: 'm8.2 12.3 2.6 2.6 5-5.6' },
  ],
  clock: [
    { type: 'circle', cx: 12, cy: 12, r: 8.5 },
    { type: 'path', d: 'M12 7.5V12l3 2' },
  ],
  faceid: [
    { type: 'path', d: 'M4 8.5v-2A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2' },
    { type: 'path', d: 'M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.4 1.2 3.6 1.2 5 0' },
  ],
  backspace: [
    { type: 'path', d: 'M8.5 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-10L3.5 12z' },
    { type: 'path', d: 'm11.5 9.5 5 5M16.5 9.5l-5 5' },
  ],
  key: [
    { type: 'circle', cx: 8, cy: 12, r: 4 },
    { type: 'path', d: 'M12 12h8.5M17.5 12v3M20.5 12v2.5' },
  ],
  wifi: [
    { type: 'path', d: 'M3 9.5a13 13 0 0 1 18 0M6 13a8.5 8.5 0 0 1 12 0M9 16.4a4 4 0 0 1 6 0' },
    { type: 'circle', cx: 12, cy: 19.5, r: 1, fill: 'ink', stroke: 'none' },
  ],
  exit: [
    { type: 'path', d: 'M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14' },
    { type: 'path', d: 'M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5' },
  ],
  'door-in': [
    { type: 'path', d: 'M10 4.5h7.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H10' },
    { type: 'path', d: 'M3.5 12H14M10.5 8.5 14 12l-3.5 3.5' },
  ],
  gate: [
    { type: 'path', d: 'M4.5 20V6.5M19.5 20V6.5M4.5 9h15M4.5 14.5h15M9.5 9v5.5M14.5 9v5.5M3 20h18' },
  ],
  buggy: [
    { type: 'path', d: 'M4.5 5.5h14M6.5 5.5V14M17 5.5l1.5 8.5M3.5 14h17v3h-17z' },
    { type: 'circle', cx: 7.5, cy: 19, r: 1.6 },
    { type: 'circle', cx: 16.5, cy: 19, r: 1.6 },
  ],
  bed: [
    { type: 'path', d: 'M3.5 18.5v-11M3.5 14.5h17v4M20.5 14.5V12a2.5 2.5 0 0 0-2.5-2.5h-6.5v5' },
    { type: 'circle', cx: 7.5, cy: 11.2, r: 1.8 },
  ],
  map: [
    { type: 'path', d: 'm9 4.5-5.5 2v13l5.5-2 6 2 5.5-2v-13l-5.5 2z' },
    { type: 'path', d: 'M9 4.5v13M15 6.5v13' },
  ],
  ticket: [
    { type: 'path', d: 'M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z' },
    { type: 'path', d: 'M14.5 7v1.5M14.5 11.2v1.6M14.5 15.5V17' },
  ],
  sparkle: [
    { type: 'path', d: 'M11 3.5c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5 3.9-.6 5.9-2.6 6.5-6.5z' },
    { type: 'path', d: 'M18.5 15.5v4.5M16.25 17.75h4.5' },
  ],
  cal: [
    { type: 'rect', x: 3.5, y: 5, width: 17, height: 15.5, rx: 2.5 },
    { type: 'path', d: 'M3.5 9.5h17M8 3v4M16 3v4' },
  ],
  board: [
    { type: 'rect', x: 3.5, y: 4, width: 17, height: 13, rx: 2 },
    { type: 'path', d: 'M8 21l4-4 4 4M7.5 8.5h6M7.5 12h9' },
  ],
  book: [
    { type: 'path', d: 'M5 4.5h11.5A2.5 2.5 0 0 1 19 7v12.5H7.5A2.5 2.5 0 0 1 5 17z' },
    { type: 'path', d: 'M5 17a2.5 2.5 0 0 1 2.5-2.5H19M9 8.5h6' },
  ],
  coins: [
    { type: 'ellipse', cx: 9, cy: 7, rx: 5.5, ry: 2.5 },
    { type: 'path', d: 'M3.5 7v4.5C3.5 12.9 6 14 9 14s5.5-1.1 5.5-2.5V7' },
    { type: 'path', d: 'M14.5 10.6c3.2.2 6 1.2 6 2.4v4.5c0 1.4-2.5 2.5-5.5 2.5s-5.5-1.1-5.5-2.5V14' },
  ],
  menu: [
    { type: 'path', d: 'M7 3.5v17M4.5 3.5v5a2.5 2.5 0 0 0 5 0v-5M17 20.5v-17c-2 1.2-3 3.5-3 6.5v4h3' },
  ],
  hk: [
    { type: 'path', d: 'M3.5 19.5v-8h17v8M3.5 16h17' },
    { type: 'path', d: 'M6 11.5V9.5A1.5 1.5 0 0 1 7.5 8h3A1.5 1.5 0 0 1 12 9.5v2' },
    { type: 'path', d: 'M17.5 3v4.5M15.25 5.25h4.5' },
  ],
  clip: [
    { type: 'rect', x: 5, y: 4.5, width: 14, height: 16, rx: 2 },
    { type: 'path', d: 'M9 4.5V3.5h6v1' },
    { type: 'path', d: 'm8.5 13 2.5 2.5 4.5-5' },
  ],
  shield: [
    { type: 'path', d: 'M12 3.5 19 6v5.5c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z' },
    { type: 'path', d: 'm9 12 2.2 2.2L15.5 10' },
  ],
  boat: [
    { type: 'path', d: 'M3 15.5h18l-2.5 4h-13z' },
    { type: 'path', d: 'M5.5 15.5 7 10h10l1.5 5.5M10 10V6.5h4V10' },
  ],
  building: [
    { type: 'path', d: 'M5 20.5V5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 15 5v15.5M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5v9M3 20.5h18M8.5 7.5h3M8.5 11h3M8.5 14.5h3' },
  ],
  tasks: [
    { type: 'path', d: 'M10 6.5h10M10 12h10M10 17.5h10' },
    { type: 'path', d: 'm3.5 6.5 1.5 1.5 2.5-3M3.5 12l1.5 1.5 2.5-3' },
    { type: 'circle', cx: 5.2, cy: 17.5, r: 1.3 },
  ],
  calcheck: [
    { type: 'rect', x: 3.5, y: 5, width: 17, height: 15.5, rx: 2.5 },
    { type: 'path', d: 'M3.5 9.5h17M8 3v4M16 3v4M9 15l2 2 4-4.5' },
  ],
  people: [
    { type: 'circle', cx: 9, cy: 8.5, r: 3.5 },
    { type: 'path', d: 'M2.5 19.5c.7-3 3.3-5 6.5-5s5.8 2 6.5 5' },
    { type: 'path', d: 'M15.5 5.3a3.5 3.5 0 0 1 0 6.4M17.5 14.8c2 .7 3.5 2.4 4 4.7' },
  ],
  briefcase: [
    { type: 'rect', x: 3.5, y: 7, width: 17, height: 12.5, rx: 2.5 },
    { type: 'path', d: 'M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17' },
  ],
  chart: [
    { type: 'path', d: 'M4 20.5h16M7 17v-5M12 17V7M17 17v-8' },
  ],
  starbubble: [
    { type: 'path', d: 'M6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5v-8A2.5 2.5 0 0 1 6.5 4z' },
    { type: 'path', d: 'm12 7.3.95 1.95 2.15.3-1.55 1.5.37 2.13L12 12.2l-1.92 1 .37-2.13-1.55-1.5 2.15-.3z' },
  ],
  trophy: [
    { type: 'path', d: 'M8 4.5h8v5a4 4 0 0 1-8 0z' },
    { type: 'path', d: 'M8 6H4.5v1.5A3 3 0 0 0 8 10.5M16 6h3.5v1.5a3 3 0 0 1-3.5 3M12 13.5v3.5M8.5 20h7M9.5 17h5' },
  ],
  idcard: [
    { type: 'rect', x: 3, y: 5.5, width: 18, height: 13, rx: 2.5 },
    { type: 'circle', cx: 8.5, cy: 11, r: 2 },
    { type: 'path', d: 'M5.5 15.5c.5-1.3 1.6-2 3-2s2.5.7 3 2M14 10h4M14 13.5h4' },
  ],
  gear: [
    { type: 'circle', cx: 12, cy: 12, r: 3.2 },
    { type: 'path', d: 'M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.5 7.5 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.4z' },
  ],
  lock: [
    { type: 'rect', x: 4.5, y: 10.5, width: 15, height: 10, rx: 2.5 },
    { type: 'path', d: 'M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2' },
  ],
  history: [
    { type: 'path', d: 'M4 12a8 8 0 1 0 2.4-5.7L4 8.5' },
    { type: 'path', d: 'M4 4.5v4h4M12 8v4.5l3 1.8' },
  ],
  heart: [
    { type: 'path', d: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z' },
  ],
  'heart-f': [
    { type: 'path', d: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z', fill: 'ink' },
  ],
  comment: [
    { type: 'path', d: 'M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.3-.2-3.3-.7L4 19.5l1.3-3.7A7.2 7.2 0 0 1 4 11.5C4 7.4 7.6 4 12 4s8 3.4 8 7.5z' },
  ],
  camera: [
    { type: 'path', d: 'M4.5 8h3l1.5-2.5h6L16.5 8h3A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-9A1.5 1.5 0 0 1 4.5 8z' },
    { type: 'circle', cx: 12, cy: 13.5, r: 3.5 },
  ],
  'cloud-off': [
    { type: 'path', d: 'M7 18.5h10.5a3.5 3.5 0 0 0 .7-6.9A6 6 0 0 0 7.5 9a4.8 4.8 0 0 0-.5 9.5z' },
    { type: 'path', d: 'M4 4l16 16' },
  ],
  'cloud-check': [
    { type: 'path', d: 'M7 18.5h10.5a3.5 3.5 0 0 0 .7-6.9A6 6 0 0 0 7.5 9a4.8 4.8 0 0 0-.5 9.5z' },
    { type: 'path', d: 'm9.5 14 2 2 3.5-4' },
  ],
  refresh: [
    { type: 'path', d: 'M20 12a8 8 0 1 1-2.4-5.7L20 8.5' },
    { type: 'path', d: 'M20 4.5v4h-4' },
  ],
  moon: [
    { type: 'path', d: 'M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z' },
  ],
  slash: [
    { type: 'circle', cx: 12, cy: 12, r: 8.5 },
    { type: 'path', d: 'm6 6 12 12' },
  ],
  'circle-dash': [
    { type: 'circle', cx: 12, cy: 12, r: 7.5, dash: '3 3.2' },
  ],
  plane: [
    { type: 'path', d: 'M3.5 13.5 10 12l3-6.5h2.2L14 12l4.5-.8a1.8 1.8 0 0 1 .5 3.5L4.5 17z' },
    { type: 'path', d: 'M6 20h12' },
  ],
  asterisk: [
    { type: 'path', d: 'M12 5v14M5.9 8.5l12.2 7M18.1 8.5l-12.2 7' },
  ],
  dialpad: [
    { type: 'circle', cx: 6.5, cy: 5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 12, cy: 5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 17.5, cy: 5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 6.5, cy: 10.5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 12, cy: 10.5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 17.5, cy: 10.5, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 6.5, cy: 16, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 12, cy: 16, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 17.5, cy: 16, r: 1.5, fill: 'ink', stroke: 'none' },
    { type: 'circle', cx: 12, cy: 21, r: 1.5, fill: 'ink', stroke: 'none' },
  ],
  google: [
    { type: 'path', d: 'M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z', fill: '#4285F4', stroke: 'none' },
    { type: 'path', d: 'M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.05 21.3 7.21 24 12 24z', fill: '#34A853', stroke: 'none' },
    { type: 'path', d: 'M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z', fill: '#FBBC05', stroke: 'none' },
    { type: 'path', d: 'M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.21 0 3.05 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z', fill: '#EA4335', stroke: 'none' },
  ],
  apple: [
    { type: 'path', d: 'M17.05 12.54c-.03-2.6 2.13-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.8 1.3 10.35.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84 1.57 0 2.01.84 3.38.81 1.4-.02 2.29-1.27 3.14-2.53.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.72-1.04-2.75-4.13zM14.47 4.9c.72-.87 1.2-2.07 1.07-3.27-1.03.04-2.28.69-3.02 1.56-.66.77-1.24 2-1.09 3.18 1.15.09 2.32-.58 3.04-1.47z', fill: 'ink', stroke: 'none' },
  ],
  mail: [
    { type: 'rect', x: 3.5, y: 5.5, width: 17, height: 13, rx: 2.5 },
    { type: 'path', d: 'm4 7 8 6 8-6' },
  ],
  logout: [
    { type: 'path', d: 'M14 4.5h3.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H14' },
    { type: 'path', d: 'M15 12H4.5M8 8.5 4.5 12 8 15.5' },
  ],
  envopen: [
    { type: 'path', d: 'M3.5 10 12 4.5 20.5 10v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z' },
    { type: 'path', d: 'm4 10.5 8 5.5 8-5.5' },
  ],
  undo: [
    { type: 'path', d: 'M9 14 4.5 9.5 9 5' },
    { type: 'path', d: 'M4.5 9.5h10a5 5 0 0 1 0 10H11' },
  ],
  plus: [
    { type: 'path', d: 'M12 5v14M5 12h14' },
  ],
  minus: [
    { type: 'path', d: 'M5 12h14' },
  ],
  sun: [
    { type: 'circle', cx: 12, cy: 12, r: 4 },
    { type: 'path', d: 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4' },
  ],
  alert: [
    { type: 'circle', cx: 12, cy: 12, r: 8.5 },
    { type: 'path', d: 'M12 7.5v5.5' },
    { type: 'circle', cx: 12, cy: 16.4, r: 1, fill: 'ink', stroke: 'none' },
  ],
  info: [
    { type: 'circle', cx: 12, cy: 12, r: 8.5 },
    { type: 'path', d: 'M12 11v5.5' },
    { type: 'circle', cx: 12, cy: 7.8, r: 1, fill: 'ink', stroke: 'none' },
  ],
  eye: [
    { type: 'path', d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' },
    { type: 'circle', cx: 12, cy: 12, r: 3 },
  ],
  'eye-off': [
    { type: 'path', d: 'M10 5.7c.6-.1 1.3-.2 2-.2 6 0 9.5 6.5 9.5 6.5s-1 1.9-2.9 3.7M6.3 7.4C3.8 9.1 2.5 12 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.4-1.2' },
    { type: 'path', d: 'M4 4l16 16M9.9 9.9a3 3 0 0 0 4.2 4.2' },
  ],
  bottle: [
    { type: 'path', d: 'M10 3.5h4M10.5 3.5v3.2L8.5 10v9a1.5 1.5 0 0 0 1.5 1.5h4a1.5 1.5 0 0 0 1.5-1.5v-9l-2-3.3V3.5' },
    { type: 'path', d: 'M8.5 13h7' },
  ],
  copy: [
    { type: 'rect', x: 8.5, y: 8.5, width: 11, height: 11, rx: 2 },
    { type: 'path', d: 'M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5' },
  ],
  'arrow-r': [
    { type: 'path', d: 'M4.5 12h15M14 6.5l5.5 5.5-5.5 5.5' },
  ],
  wave: [
    { type: 'path', d: 'M2.5 12h3l2-5 3.5 10 3-12 3 9 1.5-2h3' },
  ],
  hand: [
    { type: 'path', d: 'M8 11.5V5.5a1.5 1.5 0 0 1 3 0v5M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V13c0 4-2.5 7-6 7-2.5 0-4-1.3-5.2-3.5L4 13.2a1.4 1.4 0 0 1 2.3-1.5L8 13.5' },
  ],
  msg: [
    { type: 'path', d: 'M12 4a8 8 0 0 0-6.9 12.1L4 20l4-1.1A8 8 0 1 0 12 4z' },
    { type: 'path', d: 'M9 10.5c.3 1.7 2.8 4.1 4.5 4.5l1.2-1.2-1.6-1-.8.6c-.8-.3-1.6-1.1-1.9-1.9l.6-.8-1-1.6z' },
  ],
  pin: [
    { type: 'path', d: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z' },
    { type: 'circle', cx: 12, cy: 10, r: 2.5 },
  ],
  phone: [
    { type: 'rect', x: 7, y: 2.5, width: 10, height: 19, rx: 2.5 },
    { type: 'path', d: 'M11 18.5h2' },
  ],
  tablet: [
    { type: 'rect', x: 4, y: 3, width: 16, height: 18, rx: 2.5 },
    { type: 'path', d: 'M11 17.5h2' },
  ],
  qr: [
    { type: 'rect', x: 4, y: 4, width: 6, height: 6, rx: 1.2 },
    { type: 'rect', x: 14, y: 4, width: 6, height: 6, rx: 1.2 },
    { type: 'rect', x: 4, y: 14, width: 6, height: 6, rx: 1.2 },
    { type: 'path', d: 'M14 14h2.5v2.5M20 14v2.5M14 20h2.5M20 20h-1v-1.5' },
  ],
  share: [
    { type: 'path', d: 'M12 15V4M8 7.5l4-4 4 4M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12' },
  ],
  pencil: [
    { type: 'path', d: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4' },
  ],
} as const satisfies Record<string, readonly IconShape[]>;

/** Every icon name. A name that is not in this union is a type error. */
export type IconName = keyof typeof iconShapes;

/** All icon names, in sprite order. */
export const iconNames = Object.keys(iconShapes) as IconName[];

/** Narrows a string (a name from data, not from code) to an icon name. */
export function isIconName(value: string): value is IconName {
  return Object.prototype.hasOwnProperty.call(iconShapes, value);
}
