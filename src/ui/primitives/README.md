# UI primitives

The six building blocks every other component is made of. Import them by file (there is no `src/ui/index.ts` until
F-APP-11) or from this folder's `index.ts`. They import the theme (`@/ui/theme`) and the icon set (`@/ui/Icon`) and
nothing else, so they can never be part of an import cycle.

```tsx
import { Button, Text, Badge, Glass, PressableScale } from '@/ui/primitives';

<Text role="title" tone="lagoon">Approvals</Text>
<Button label="Approve" onPress={approve} />
```

| Export | What it is |
|---|---|
| `Text` | One of the ten type roles (`role`, default `body`) in a tone (`tone`, default `text`). Scales with Dynamic Type up to the role's cap (1.6 running text, 1.3 titles and numerals). Roboto in every role except `largeTitle`, the brand serif of the large screen title and the Home greeting. `weight` ("regular", "medium", "semibold") picks another Roboto weight for one piece of text; `light` is the reading weight (Regular) on body, callout and subhead; `tabular` gives equal-width digits. |
| `PressableScale` | A pressable that scales to 0.97 in 140 ms (a fade under Reduce Motion), with an optional `haptic`, a 44 pt hit area (a measured `hitSlop`), `scaleTo`, `pressedOpacity` and `inert` (busy: no press feedback and no onPress, onLongPress, onPressIn or onPressOut; not announced as disabled). A button by default. |
| `Badge` | A coral pill with black digits. `count` 0 renders nothing; above `max` (99) it reads `99+`. |
| `Glass` | The floating surface of the tab bar, toolbar buttons, sheets and action bars: `variant` `bar`, `soft` or `sheet`. iOS 26 Liquid Glass, else a blur under the glass fill, else (Android, Reduce Transparency) an opaque card fill. `style` places it, `contentStyle` lays out its children. |
| `Button` | `variant` primary (coral, black ink), secondary, tinted, danger, passkey; `size` md (54) or sm (44); `icon`, `loading` (+ `loadingLabel`), `disabled`, `block`, `tag`. Built on `PressableScale` and `Text`. |
| `Spinner` | The ring the button shows while it works. It keeps turning under Reduce Motion. |

## Rules these files keep, and callers must too

- **Ink.** Coral is a fill with black ink (`tone="onCoral"`), never text. Text on a solid lagoon, tealInk, skyInk or
  danger fill uses `tone="solidInk"` (white in light, the dark background in dark). `Text` tones are the theme's
  text colours, each 4.5:1 on the surfaces `pairs.ts` lists.
- **Disabled stays readable.** A disabled button is a grey fill with `muted` ink, 4.5:1 or better in both schemes.
- **Every control has a role, a label and a state.** `Button` sets `accessibilityRole="button"`, takes its label from
  `label`, and reports `busy` and `disabled`. A `PressableScale` with no text of its own needs an `accessibilityLabel`.
- **No fixed heights on text.** Buttons use `minHeight`; labels wrap.
- **Reduce Motion** removes the scale and keeps a fade; the spinner still turns. Both opt out of Reanimated's own
  Reduce Motion handling (`ReduceMotion.Never`), which would otherwise snap the fade and freeze the spinner; tests of
  the phone setting turn on Reanimated's flag too, with `setSystemReduceMotion` from `testing/`. **Reduce Transparency** makes
  `Glass` an opaque card-colour fill.

## Decisions worth knowing

- `Glass` leaves Liquid Glass alone: the system draws its edge light, so the highlight, hairline and drop shadow
  are only added on the blur and opaque surfaces. The `sheet` variant has no hairline, as the mockup's `.sheet`. Check on an iOS 26 device that the native edge looks right next to
  the others.
- `PressableScale` is `Animated.createAnimatedComponent(Pressable)`: its `style` can be an object, an array or a
  function of `{ pressed }`. It is flattened, and its `opacity` and `transform` are composed with the press
  animation: the fade multiplies the opacity and the scale is appended to the transform. Give `transform` as an
  array; the string form is dropped.
- `Button` secondary uses the theme's `sep` colour for its ring (the mockup's 18 % lagoon is 12 % here, 16 % in dark),
  and sky ink when `size="sm"` as the mockup's small button does.
- `Pill` and the other display parts are not here: the passkey button's "Recommended" pill comes in
  through the `tag` prop, so this folder does not import the display components.

## Tests and gallery

`testing/` holds `renderThemed`, `themed`, `SCHEMES` and `flat` for the tests (a `ThemeProvider` with every setting
forced, and style flattening). RNTL 14 is asynchronous: `await render`, `await fireEvent.press`. `stories.tsx`
exports `stories: Story[]` (`{ id, title, render }`) for the dev gallery; the gallery wraps each story in a
`ThemeProvider`.
