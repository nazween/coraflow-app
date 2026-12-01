# Controls and inputs

Fifteen controls for forms, toolbars, pickers and the PIN and code screens. Import by file, or from this folder's
`index.ts` (there is no `src/ui/index.ts` barrel until F-APP-11). They build on the theme (`@/ui/theme`), the icons
(`@/ui/Icon`) and the primitives (`@/ui/primitives`), and nothing else in `src/ui`. The filled `Button` is a primitive,
not here.

```tsx
import { Field, Segmented, Switch, PinPad, PinDots } from '@/ui/controls';

<Field label="Employee ID" prefix="TEST" value={id} onChange={setId} error={idError} />
```

## What is here

| Export | What it is |
|---|---|
| `GlassButton` | The toolbar button on soft glass: `icon` + `accessibilityLabel` (44 pt circle) or `label` (text pill, sky ink); `badge`, `disabled`, `haptic`. Shrinks to 0.92 when pressed. |
| `LinkButton` | A text button in sky ink: `label`, `size` md (17 pt) or sm (15 pt), `icon` after the words, fades to 0.55 when pressed. Role `button`; pass `accessibilityRole="link"` for something that opens a page. |
| `Field` | A single-line input: caps `label`, `prefix`, `secure` (reveal button), `hint`, `error` (red outline, alert icon, announced), `disabled`. |
| `TextArea` | A multi-line input that grows from 64 pt to `maxHeight` (200), then scrolls. Same label, hint and error as `Field`. |
| `Segmented` | Two to five equal segments with a sliding thumb; each `option` has `value`, `label`, optional `count`. A radio group. |
| `Switch` | 51 x 31 on/off switch with a 27 pt knob and an on bar / off ring mark. |
| `Chip`, `ChipGroup` | A pickable pill (`selected`, `icon`, `count`), and a wrapping group of them for one choice (radio) or several (`multiple`, checkboxes). |
| `Checkbox`, `CheckRow`, `CheckboxMark` | A 24 pt box in a 44 pt touch area; a row with words (`description`, `leading` optional); the bare picture of the box. |
| `Stepper` | Minus, number, plus in a pill: `min`, `max`, `step`, `label`. |
| `SearchField` | A 44 pt search pill with a clear button and a Cancel link that slides in. |
| `PinPad`, `PinDots` | The keypad (78 pt keys, Roboto SemiBold digits, biometric and delete keys) and the six dots with their error and success feedback. |
| `OtpBoxes` | Six boxes over one invisible input: typing, paste and SMS autofill; `onComplete` once with six digits. |
| `stories` / `controlsStories` | The gallery entries (`./stories.tsx`): one per control. |

Exports also include the prop types, `SWITCH_WIDTH`, `SWITCH_HEIGHT`, `PIN_LENGTH`, `OTP_LENGTH` and the `CodeStatus`
type (`'idle' | 'error' | 'ok'`).

## Rules every control keeps

- **Controlled.** `value` (or `selected`) and `onChange(newValue)`. The handler gets the value, not an event, so it can
  be react-hook-form's `field.onChange` as it is: `<Controller render={({ field, fieldState }) => <Field {...field} error={fieldState.error?.message} />} />`.
  `Field`, `TextArea`, `SearchField` and `OtpBoxes` take a ref to the `TextInput` (react-hook-form calls `focus()` on it)
  and ignore `name`.
- **Role, label and state.** Every control has an `accessibilityRole`, a label (`accessibilityLabel` is required where
  the control has no text of its own: icon `GlassButton`, `Switch`, `Checkbox`, `Segmented`, `ChipGroup`), and reports
  `checked` and `disabled`. Switch is `switch`; Segmented is a `radiogroup` of `radio`s; ChipGroup is a `radiogroup` of
  radios (one choice) or a set of `checkbox`es; a code input is a text field labelled "6-digit code".
- **44 pt.** A control smaller than 44 pt gets a measured `hitSlop` (from `PressableScale`); a parent must leave room,
  because Android does not deliver touches outside a parent's bounds. `Switch` (31 pt high) needs 7 pt above and below.
- **Disabled stays readable.** A disabled control is grey (`fill` or `fill2`) with `muted` ink, which holds 4.5:1 on
  both. Nothing is dimmed with opacity except the `Switch`, which has no text (its row's label carries the words).
- **Colours.** Outlines of fields and boxes are `lineStrong` (3:1). Ink on a solid lagoon or tealInk fill is
  `theme.solidInk`, never white. Coral is not used here.
- **Reduce Motion** removes travel and scale and keeps fades: the `Segmented` thumb appears at the new segment with a
  fade, the `Switch` knob jumps while the track fades, the `SearchField` Cancel appears at full width with a fade, the
  `Checkbox` tick is there at once, the `Stepper` number does not pop, a `PinDots` or `OtpBoxes` digit appears without
  its pop, and the shake of a wrong PIN or code becomes a flash of
  red. All animations pass `ReduceMotion.Never` (see `feedback.ts`), so Reanimated's own system handling does not snap
  the fades.
- **Dynamic Type.** Text scales to the role's cap (1.6 running text, 1.3 titles and numerals). Rows use `minHeight`; labels wrap.
  The PIN keys, OTP boxes and Switch are fixed-size shapes with digits that fit at the cap.
- **Haptics** (`@/ui/theme` `haptic`, off when the user turned them off): selection when a `Switch`, `Segmented`, `Chip`,
  `Checkbox` or `CheckRow` changes; light for each digit that lands in `PinDots` or `OtpBoxes`; error for a wrong code,
  success for a right one. `PinPad` plays none (`PinDots` does), so a digit is not buzzed twice.

## The code controls

`PinDots` and `OtpBoxes` take a `status`:

- `idle` while typing.
- `error`: error haptic, red outline, shake (360 ms; a flash of red under Reduce Motion). Set it back to `idle` when the
  next digit is typed or the code is cleared, so a second wrong code shakes again.
- `ok`: success haptic, teal outline, one after another 45 ms apart (the filled dots of `PinDots` also grow to 1.18).

`OtpBoxes` sets `textContentType="oneTimeCode"` (iOS) and `autoComplete="sms-otp"` (Android) on an input that
covers the boxes. The input is hidden with transparent text, not `opacity: 0`: iOS does not hit-test a view under 0.01
alpha, so a zero-opacity input could not be tapped or long-pressed for Paste. Pressing the boxes also focuses it, the
caret is held at the end of the code, and the boxes are hidden from screen readers (the input reads the value). It drops everything but digits and keeps the first six. `onComplete` fires once each time the value
reaches six digits, and again after it has been cleared (by the user or by the caller) and refilled.

## Decisions worth knowing

- **Outline colours at rest.** The mockup draws the chip ring at 20 % lagoon and the prefix separator at 22 %; there is
  no token for them, so both use `sep` (12 %, 16 % in dark), as the secondary `Button` does. Field, text area and code
  box outlines are `lineStrong` as the mockup.
- **Segmented in dark.** The thumb is `keyPressed` on a `fill` track (lighter than the track, as on iOS); in light it is
  `card` on `fill2`. The count pill is `lagoonTint`, except on the chosen segment
  of a disabled control, where it drops the pill (muted on the tinted pill over the dark thumb was 3.6:1). Every pairing,
  disabled ones included, is tested at 4.5:1. The thumb is hidden while `value` matches no segment.
- **Switch knob** is white in both schemes (`card` in light, `text` in dark); the on bar is `solidInk` on tealInk.
- **Checkbox tick** is revealed by a clip that widens left to right over 240 ms, not a stroke-dash draw: the tests
  cannot read an animated SVG prop, and over 9 pt the two look the same.
- **Field and TextArea outlines** are separate overlay layers (a 1.5 pt rest ring and a 2 pt ring that fades in over
  200 ms on focus or error), so the field does not change size when focused.
- **Cancel in `SearchField`** is a clipped slot whose width animates to the measured width of "Cancel" (so Dynamic Type
  is respected). The mockup pads the whole search row (16 pt sides, 10 pt below); the control does not, the screen does.
- **`Chip` `count`, `CheckRow` `description` and `leading`** are additions for screens that need them (category chips
  with counts, staff rows with a department).
- **A View with a role is not an accessibility element for the test library**, so the group containers (`radiogroup`)
  are found by `testID`, not `getByRole`. On a real phone a screen reader reads each radio with its state.

## Tests and gallery

`__tests__/` has one file per control (render, interaction, both colour schemes, Reduce Motion, haptics, contrast),
using the helpers in `@/ui/primitives/testing`. Notes for whoever extends them:

- RNTL 14 is asynchronous: `await render`, `await fireEvent.press`. Animations run on fake timers: `jest.useFakeTimers()`
  and `act(async () => { jest.advanceTimersByTime(ms) })`, then `toHaveAnimatedStyle`.
- Give each animated view its own `useAnimatedStyle`: one handle shared by two views updates only one of them under Jest.
- `StyleSheet.absoluteFillObject` no longer exists in React Native 0.86: spread `StyleSheet.absoluteFill`.
- `rerender` replaces the tree, so wrap the new element in `themed(...)` to keep the theme.

`stories.tsx` exports `stories: Story[]` for the dev gallery, which wraps each story in a `ThemeProvider`.
