/** Corner radii, in points, from the mockup. */
export const radius = {
  card: 18,
  sheet: 40,
  tabbar: 33,
  bar: 36,
  btn: 27,
  btnSm: 22,
  seg: 14,
  segThumb: 11,
  field: 16,
  choice: 22,
  tile: 17,
  toast: 26,
} as const;

export type RadiusToken = keyof typeof radius;
