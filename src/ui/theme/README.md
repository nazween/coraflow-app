# Theme: Direction A "Lagoon Glass"

Design tokens for the whole app, as TypeScript. The source of truth is the approved mockup
(`design/mockups/a-lagoon-glass/index.html`, its `:root` block and the sky CSS) and plan section 10.

```tsx
import { ThemeProvider, useTheme } from '@/ui/theme';

function Card() {
  const theme = useTheme();
  return <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, ...theme.shadow.card }} />;
}
```

Mount `ThemeProvider` once, above the navigation. Outside a provider `useTheme()` returns the light theme, so a
component test can render without one.

## What is here

| File | What it holds |
|---|---|
| `color.ts` | `lightColors` and `darkColors`, 39 identical keys. The header lists every dark value that was chosen or changed. |
| `type.ts` | Ten text roles: `largeTitle` 34, `title` 28, `title2` 24, `section` 21, `body` 17, `callout` 16, `subhead` 15, `caption` 13, `numeralL` 40, `numeralXL` 52. Each has `fontFamily`, `fontSize`, `lineHeight`, `letterSpacing`, `maxFontSizeMultiplier` (and `fontVariant` on the numerals). `typeStyleWithWeight(role, faces, weight)` gives a role in another Roboto weight. |
| `fonts.ts` | `loadFonts()`, `USE_BRAND_FONTS`, the four font slots, the system fallback. |
| `fontAssets.ts` | The four font files in `assets/fonts`, each behind an optional `require`. |
| `space.ts`, `radius.ts` | The scale (4, 8, 12, 16, 20, 26), `gutter` 16, `rowMinHeight` 58, `hit` 44, and the twelve radii. |
| `shadow.ts` | Seven shadows as iOS shadow props or an Android elevation. |
| `motion.ts` | Six easings (`bezier` as numbers, `easing` as Reanimated values) and eight durations. |
| `sky.ts`, `useSkyName.ts` | The three skies and their sign-in washes, `skyFor(date)`, `useSkyName()`, the sun's arc. |
| `haptics.ts` | `haptic(kind)` and the app switch `setHapticsEnabled()`. |
| `contrast.ts`, `pairs.ts` | WCAG helpers and the colour pairs the design allows. |
| `ThemeProvider.tsx`, `theme.ts` | The provider and the `Theme` object. |

## Rules that bind every component

- **Coral `#F3955F` is a fill with black ink** (`color.onCoral`). It is never text on a light surface (2.26:1) and
  never carries white text. Coral-family text uses `coralInk`.
- **Text colours** are `text`, `muted`, `lagoon`, `skyInk`, `tealInk`, `coralInk` and `danger`. `pairs.ts` lists the
  pairs with a surface that hold 4.5:1; `contrast.test.ts` checks them in both schemes. Four light pairs are not
  allowed because the mockup's exact values miss 4.5:1: `danger` on `fill`, `fill2` and `pressed`, and `coralInk` on
  `fill2`. They are `FORBIDDEN_TEXT_PAIRS.light`; a destructive row presses to `pressedCard`. Dark has no exceptions.
- **Ink on solid fills.** Text and icons on a solid `lagoon`, `tealInk`, `skyInk` or `danger` fill (the dark primary
  button, the destructive button, badges, icon circles, timeline dots, the camera badge) use `theme.solidInk`
  (`SOLID_INK[scheme]`): white in light, the dark `bg` (`#0B1418`) in dark. Never hardcode `#FFFFFF` on these fills:
  in dark they are light colours and white on them is 1.1-2.5:1. `contrast.test.ts` checks all eight pairs.
- **Field outlines** use `lineStrong` (3:1 or better on every base surface). `chevron`, `switchOff` and
  `disabledIcon` are decorative or disabled and exempt.
- **Greeting ink on the sky** is fixed per sky (`palette.ink`) and does not follow the colour scheme: the sky is an
  illustration and stays bright in dark mode. Only the sea band fades into the scheme's `bg`.
- **The sign-in wash** (`theme.sky[name].signIn`) does follow the scheme: it ends in the scheme's `card`, and in dark
  its upper stops are the light ones at 18 %, 10 % and 4 % over the dark card. Title (`lagoon`) and subtitle
  (`muted`) hold 4.5:1 on it in both schemes; draw the PIN pane's page as `card` below the 300 pt wash.
- **Dynamic Type.** Spread a role into a style and pass `maxFontSizeMultiplier` to `<Text>`. Running text scales to
  1.6, the four titles and the numerals to 1.3. Rows and bars use `minHeight`, never a fixed height on text.
- **Reduce Motion / Reduce Transparency.** `theme.reduceMotion` and `theme.reduceTransparency` combine the system
  settings with Reanimated's flag. Components drop travel and scale and keep fades; glass becomes an opaque fill.
- **Toast ink** is `TOAST_INK` (white) in both schemes; the toast background is `color.toastBg`.

## Wiring other tasks must do

- **Fonts:** the root layout calls `loadFonts()` once and holds the splash screen until it settles. Until then, and
  when `USE_BRAND_FONTS` is false or a file is missing, every slot uses the system font with its weight set on it
  (500 for display, 400, 500 and 600 for the Roboto slots). The family names are the font file names:
  `QuicheSans-Medium`, `Roboto-Regular`, `Roboto-Medium`, `Roboto-SemiBold`. Quiche Sans is purchase-only: the owner
  confirms the licence before any store build. Roboto is under the SIL Open Font Licence (`assets/fonts/Roboto-OFL.txt`).
- **Which face where (owner rule, build 209).** The brand serif is for the large screen title and the Home greeting
  only: the `largeTitle` role, used by `NavBar` (`largeTitle`) and `SkyGreeting`, and nothing else in the kit. Every other
  role is Roboto: `title`, `title2`, `section` and the two numerals SemiBold 600; `body` Regular 400; `callout`, `subhead`
  and `caption` Medium 500. Pick another weight for one piece of text with `<Text weight="regular|medium|semibold">`
  (Button and LinkButton labels are Medium, the inline bar title SemiBold), never with a `fontWeight` style: on Android a
  bundled family has no weight axis, so only the weight slot works. `largeTitle` ignores `weight`. A new screen that wants the brand serif for a
  headline other than a large nav title should not: ask the owner first, because `typeSpecs.largeTitle` is the only
  display role and `typography.test.tsx` fails if the kit uses it anywhere else.
- **Haptics setting:** the settings feature stores the user's choice device-scoped and calls
  `setHapticsEnabled(choice)` at start-up and whenever it changes. Until it does, haptics are on.
- **Sky:** the Home sky component reads `useSkyName()` and `theme.sky[name]`. There is no manual control.

## Dark mode

Follows the system setting unless the person chooses Light or Dark under Me > On this phone > Appearance (X-APP-01: `useAppearance`, `setAppearance`; the choice is stored on the device). The dark values start from plan section 10 and all
passed the contrast test unchanged. The ones the plan does not give (tints, sand, `lineStrong`, glass variants,
pressed states, toast) are chosen in `color.ts`, where the header explains each. Two things that are not colour
tokens also change with the scheme: `theme.solidInk` and the sign-in wash. `ThemeProvider` takes a `scheme`
prop for previews and tests only.
