/**
 * The look of the website's sign-in page (portal: resources/views/auth/login.blade.php), as constants.
 *
 * The sign-in screens are a brand page, like the website's: a diagonal gradient, the white logo and a white card. They
 * look the same in the light and the dark scheme, so nothing here comes from the theme. Every colour that is not the
 * gradient is the website's own value, and each pairing of ink on surface keeps 4.5:1.
 */

/** The page: `linear-gradient(135deg, #F3955F 0%, #F1A0C0 50%, #A0DBF8 100%)`, coral at the top corner to sky at the bottom. */
export const BRAND_GRADIENT = {
  colors: ['#F3955F', '#F1A0C0', '#A0DBF8'] as const,
  locations: [0, 0.5, 1] as const,
  /** CSS 135deg is "towards the bottom right corner": from the top left corner to the bottom right one. */
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
} as const;

/** The primary button's gradient (`.btn-primary`): coral to pink at the same angle. */
export const BUTTON_GRADIENT = {
  colors: ['#F3955F', '#F1A0C0'] as const,
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
} as const;

/**
 * The ink on the gradient button. The website prints white here, but coral never carries white text (master plan
 * section 1, rule 10: white on #F3955F is 2.3:1), so the label is black (9.3:1 on coral, 10.5:1 on pink).
 */
export const BUTTON_INK = '#000000';

/** The website's greys and accents, by the CSS class that uses them. */
export const WEB = {
  white: '#FFFFFF',
  /** `text-gray-900`: the card title and the text typed into a field. */
  ink: '#111827',
  /** `.si-label`, the segment labels, "Remember me": gray-700. */
  label: '#374151',
  /** `.si-hint`, the field icons, the "or" line: gray-500. 4.8:1 on white. */
  muted: '#6B7280',
  /** A control that cannot be used (the "PIN locked" segment): gray-600, so that it still holds 4.5:1 on the gray track. */
  disabled: '#4B5563',
  /** A field's border (`.si-fld`): gray-300. */
  fieldBorder: '#D1D5DB',
  /** A divider (`.si-or`, `.si-menu hr`): gray-200. */
  line: '#E5E7EB',
  /** The segmented switch's track (`.si-seg`): gray-100. */
  track: '#F3F4F6',
  /** "Forgot password?" (`.si-link`): a deep orange that holds 5.3:1 on white. */
  link: '#A65628',
  /** The prefix chip (`.si-chip`): a pale coral fill with brown ink. */
  chipFill: '#FEF5F0',
  chipInk: '#88461F',
  /** The focus ring and border of a field: brand coral. */
  focus: '#F3955F',
  focusRing: 'rgba(243,149,95,0.25)',
  /** A field with an error (`.si-bad`) and its message (`.si-fielderr`). */
  danger: '#DC2626',
  dangerInk: '#991B1B',
  /** The banners (`.si-err`, `.si-note`, `.si-warn`): fill, border and ink. */
  errorFill: '#FEF2F2',
  errorLine: '#FECACA',
  noteFill: '#F3F4F6',
  noteLine: '#E5E7EB',
  warnFill: '#FFFBEB',
  warnLine: '#FDE68A',
  warnInk: '#92400E',
  /** The border of the Passkey, Google and Apple buttons (`.si-tri`). */
  methodBorder: '#747775',
  /** The card's shadow (`shadow-xl`). */
  shadow: '#000000',
} as const;

/** Sizes from the website's CSS, in points. */
export const METRICS = {
  /** `.w-full.max-w-md`: the card is never wider than this, so on an iPad it stays a card. */
  cardMaxWidth: 448,
  /** `rounded-2xl`. */
  cardRadius: 16,
  /** `.si-page` padding: 24, and 14 on a phone (the page's own `@media (max-width: 480px)`). */
  pagePadding: 14,
  /** `.si-card` padding: 32, and 20 by 18 on a phone. */
  cardPaddingX: 18,
  cardPaddingY: 20,
  /** The logo is `h-20` (80) on the website; the app's logo is the full mark with its words, so a little taller. */
  logoHeight: 96,
  /** `.si-fld`, `.si-idf`: 48 high, 12 radius. */
  fieldHeight: 48,
  fieldRadius: 12,
  /** `.si-seg`: 50 high, a 12 radius track and 9 radius thumb, 3 of padding. */
  segHeight: 50,
  segRadius: 12,
  segThumbRadius: 9,
  /** `.si-tri`: the three method buttons are 46 high. */
  methodHeight: 46,
  /** The smallest tappable size (HIG, and the website's own 44). */
  hit: 44,
} as const;

/** The footer line under the card: "© 2026 Cora Cora Maldives. All rights reserved." */
export function footerText(now: Date = new Date()): string {
  return `© ${now.getFullYear()} Cora Cora Maldives. All rights reserved.`;
}
