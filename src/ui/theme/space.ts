/** Spacing and layout constants, in points. */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 26,
  /** Side margin of grouped lists and cards. */
  gutter: 16,
  /** Minimum height of a list row. Rows grow with Dynamic Type, they never clip. */
  rowMinHeight: 58,
  /** Minimum size of anything tappable. */
  hit: 44,
} as const;

export type SpaceToken = keyof typeof space;
