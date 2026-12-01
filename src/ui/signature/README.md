# Signature pieces

The parts of Direction A "Lagoon Glass" that make the app look like itself: the Home sky, numerals that count up, the
limit gauge, the count cards of the Home and Admin screens, the launcher tile and the quick-action tiles that people
can rearrange. Source of truth: `design/mockups/a-lagoon-glass/index.html` (the sky CSS at lines 350 to 456, the cards
and tiles on screens 2, 3, 9 and 12) and plan section 10.

```tsx
import { Sky, SkyGreeting, Widget, WidgetGrid, QuickActionGrid, CountUp, Gauge, Tile } from '@/ui';
```

| Export | What it is |
|---|---|
| `Sky`, `SkyGreeting`, `SkyText`, `useSky()` | The 344 pt Home header and the greeting that sits on it. |
| `SKY_BODY_OVERLAP`, `greetingFor(skyName)`, `maldivesDateLabel(date)` | The 22 pt that content under the sky overlaps it by; "Good morning" / "Good afternoon" / "Good evening"; "Sunday, 22 November" in Maldives time. |
| `CountUp`, `formatCount(n, decimals)` | A number that counts up in 500 ms. |
| `Gauge`, `gaugeTone(ratio)`, `gaugeRatio(value, max)` | The 12 pt limit bar with the tick at 80 %. |
| `Widget`, `WidgetGrid`, `widgetLabel()` | The count card, in a solid and a dashed "proposed" variant, and the two-column grid for them. |
| `Tile`, `matchRange(label, query)` | The launcher tile, in the brand accent of its app, with the search match underlined. |
| `QuickActionTile`, `QuickActionGrid` | The quick-action card, and the four-column grid that lets people drag them into a new order. |
| `signatureStories` | The gallery entries (`/dev/gallery`). |

## Sky

```tsx
<Screen navBar={<NavBar title="Home" trailing={bell} />}>
  <Sky>
    <SkyGreeting name="Alex" line="Front Office, 07:00 to 16:00" lineIcon="clock" />
  </Sky>
  <View style={{ marginTop: -SKY_BODY_OVERLAP }}>{/* the cards start 22 pt up into the sea, as the mockup's body does */}</View>
</Screen>
```

- **Which sky.** `skyFor(now)` from the theme: morning 05:30 to 10:59, midday 11:00 to 16:59, evening 17:00 to 05:29, in
  Maldives time (UTC+5) whatever the phone's zone is. There is no manual control in the app; the gallery's `name` prop is
  for looking at one.
- **When it looks again.** At the start of every minute and whenever the app returns to the foreground (`useSkyClock` in `useSkyState.ts`, not exported),
  so a phone clock that was changed is noticed within a minute. The theme's `useSkyName()` only wakes at the three
  boundaries; this one is the one the Sky uses, and its date follows the clock too (the greeting's date turns over at
  midnight).
- **The change.** The new sky fades in over 1.2 s (`duration.sky`) on top of the old one, which drops away at the end;
  the sun glides along its arc to the new place (1.8 s) while its colours cross-fade. Under Reduce Motion the change is
  instant, the sun does not travel and the four glints on the water stand still.
- **Parts**, bottom to top: three skies (the evening one has eleven stars), the sun with its ring and glow, three seas
  with a shimmer under the sun, a 1 pt highlight and the glints, three rows of villas. Horizontal positions are scaled
  from the mockup's 393 pt to the width the sky is laid out at. Sky colours come from `theme.sky`; only the sea fades
  into the scheme's `bg`, so the picture looks the same in light and dark.
- **Accessibility.** The picture is hidden from screen readers (`accessibilityElementsHidden`,
  `importantForAccessibility="no-hide-descendants"`, no touches). The children are not.
- **Long names.** The sky stays 344 pt, so `SkyGreeting` keeps to its room at every text size: the date is one line, the
  "Good morning, <name>" title two lines (a long name shrinks to fit rather than wrapping to a third), and the line under
  it one line, shrinking before it is cut.
- **Ink.** The greeting's colour comes from the sky, not from the colour scheme: dark teal on the bright skies, white on
  the evening one. Use `SkyText` (or `useSky().ink`) for anything you put on it.
- **Under the nav bar.** Inside a `Screen` with a `NavBar` the sky pulls itself up by the bar's height, so the bar floats
  over it (pass `underNavBar={false}` to stop that), and the greeting starts 104 pt from the top or 4 pt under the bar,
  whichever is lower.

## CountUp

`<CountUp value={268} />` counts from 0 in 500 ms along the theme's ease-out curve, in a 40 pt Roboto SemiBold numeral
with equal-width digits (`role`, `tone`, `format`, `decimals`, `from` and `duration` change that). A new value counts
on from the number showing. Under Reduce Motion, or with `animate={false}`, the value is just there.

- The label is the final number from the first frame and never changes while it counts, so a screen reader hears it once.
  `announce` also announces a value that changes while the screen is open, once, as the number it ends on.
- The digits are written from a `requestAnimationFrame` loop on the JS thread: a React Native `Text` cannot be animated
  on the UI thread, and a handful of numerals cost nothing. The loop stops when the component unmounts.

## Gauge

`<Gauge value={51.2} max={60} accessibilityLabel="85 percent of your 60 dollar limit used" />`

A 12 pt track in `fill2`; the fill is the teal ink up to 80 %, the coral ink from 80 % and the danger red from 100 %,
with a 2 pt tick at 80 % that sticks out 3 pt on each side. The fill stops at the end of the track however far over the
limit the value is. It grows in 340 ms, and in 500 ms the first time (to go with the amount counting up); under Reduce
Motion it jumps. It is one image for a screen reader and its label must carry the value; the default is "85 percent
used, near the limit" (the words come from 80 % and 100 %, because colour alone says nothing).

## Widget and WidgetGrid

```tsx
<WidgetGrid>
  <Widget icon="exit" label="Exit passes" value={14} caption="waiting for you" attention opens="Exit passes" onPress={open} />
  <Widget icon="hk" label="Housekeeping" value={61} unit="%" spokenValue="61 percent" caption="38 of 62 villas done" progress={0.61} />
  <Widget icon="book" label="City ledger" value={5120} formatValue={(n) => `$${formatCount(n / 100, 2)}`} caption="this period" />
  <Widget icon="trophy" label="League" value="Semifinal" caption="National League" />
  <Widget icon="plane" label="Departures" value={9} caption="leaving today" proposed />
  <Widget icon="clip" label="Open audits" state="error" onPress={retry} />
</WidgetGrid>
```

- A card is at least 132 pt high (112 when `proposed`) and grows with the text. The number is 40 pt for a count, 32 pt for
  a word or a formatted amount, 27 pt when that is nine characters or more; the proposed variant is 30 / 24 / 24. It
  never wraps (it shrinks first), and it scales with the text size up to 1.3.
- `value` as a number counts up (`formatValue` writes money, ranks and so on); as a string it is shown as it is.
  `state="loading"` shows skeletons with the real label; `state="error"` shows an en dash and "Couldn't load · tap to
  retry", and its `onPress` is the retry. `attention` turns the icon square warm. `progress` (0 to 1) draws the 6 pt bar.
- **One button for a screen reader.** The label reads the name, the value, the caption and where it opens: "Exit passes:
  14, waiting for you. Opens Exit passes." A proposed card starts with "Proposed, not on the web today." The label is
  built by `widgetLabel()`, so a screen can compose its own. Digits are never read mid-count.
- `WidgetGrid` has two columns with 10 pt between them and every card as tall as the tallest in its row; at a system text
  size of 1.3 or more it falls to one column.

## Tile

`<Tile icon="exit" accent="teal" label="Exit pass" query={search} onPress={open} />`: a 56 pt square in the app's brand
accent (see "Brand accents" below) with the app's icon over its name. Held, it shrinks to 94 % and its square glows (the
glyph colour at 16 %); under Reduce Motion it fades to 70 % instead of shrinking and the glow stays. The first word of
`query`, found anywhere in the name, is underlined in the sky ink (iOS draws the underline in that colour; Android draws
it in the text colour). Lay tiles out four to a row with `style={{ width: '25%' }}`; the filtering is the launcher's job
(`searchModules` in `src/lib/modules`). The name is one button for a screen reader and stays in the page text colour.

## Brand accents (X-APP-10)

Each app wears one of six hues from the Cora Cora palette, by meaning: **teal** passes, access and safety, **sky** trips,
events, activities and getting around, **coral** people, HR and where staff live, **gold** money and food, **pink** voices
and play (feed, notifications, reviews, the league), **lagoon** the working core (home, tasks, housekeeping, settings).

- Colours: `accentColorsFor(scheme)` in `src/ui/theme/color.ts` (import by file, `@/ui/theme/color`). Each accent is
  `{ from, to, ink }`: a soft tint that deepens a step toward the bottom-right corner, and the glyph in the stronger shade of
  the same hue. Dark uses deeper tints (the hue at 12 to 34 % over the card; coral, gold, pink and sky tuned by hand so
  each tile keeps a clear hue instead of going grey) and the dark scheme's own inks. The glyph holds
  4.5:1 on both stops of its tile in both schemes (the brief asks for 3:1); `accentColors.test.ts` checks it.
- Who wears what: `src/ui/signature/accents.ts`. `accentForModule(id)`, `accentForIcon(icon)` and
  `resolveAccent({ module, icon, group })`, which falls back from the module to the icon, to the launcher group, to lagoon.
  The icon list exists because a Home quick action only knows its icon; it is held in step with the modules by
  `src/features/shell/__tests__/moduleAccents.test.ts` (every installed module resolves an accent of its own and its icon leads
  to the same one) and by the catalogue check in `accents.test.ts`. **A new module needs a line in `ACCENT_MEMBERS`**: add its id
  and its icon under the hue that fits its meaning.
- The square: `AccentSquare` (`icon`, `accent`, `size`, `radius`, `iconSize`, `pressed`), shared by `Tile` and
  `QuickActionTile`. It is decorative; the button around it carries the name.
- Not exported from the `@/ui` barrel on purpose: import `accents.ts` and `AccentSquare` by file.

## QuickActionTile and QuickActionGrid

```tsx
<QuickActionGrid
  items={[{ id: 'wifi', label: 'WiFi code', icon: 'wifi' }, { id: 'exit', label: 'Exit pass', icon: 'exit' }]}
  onPress={(id) => open(id)}
  onReorder={(order) => save(order)}   // order is every id, in the new order
  onDragChange={(dragging) => setScrollEnabled(!dragging)}
/>
```

`QuickActionTile` is one card (a 42 pt icon square in the brand accent of its icon, `accent` to choose another, over a 13 pt
name, a count `badge` on the corner) and works alone. Its square glows while the card is held. `QuickActionGrid` lays tiles out four to a row (`columns`, `gap`) and, when it has `onReorder`, lets people
rearrange them:

- **Hold** a tile for 380 ms: it lifts (scale 1.08, a deeper shadow, a light haptic) and the others dim to 80 %.
- **Drag** it: it follows the finger (sideways only, a fifth as far up and down on a one-row grid), the tiles it passes
  slide aside in 260 ms with a selection haptic for each swap.
- **Let go**: it settles into its slot in 300 ms and `onReorder` gets the ids in the new order, once. A drop on its own
  slot reports nothing. A gesture the system cancels puts everything back and reports nothing.
- **One at a time.** While a tile is held, a long press on another tile does nothing: it does not lift, move tiles or
  call `onDragChange`, and every tile ends at rest whichever finger lets go first.
- **VoiceOver and TalkBack** get "Move left" and "Move right" on every tile (not where there is no room). They do the
  same, say "WiFi code moved to position 2 of 4", play a selection haptic and call `onReorder`.
- **The parent decides.** The grid shows the new order at once. The parent should apply it to `items`; to undo it (a
  rejected save) it passes the previous order again and the tiles glide back. A different order from outside always wins.
- Tiles sit at fixed slots and move with transforms, so a drop never makes the layout jump. Every tile takes the height of
  the tallest, so a long name at a large text size makes the whole row taller. Each tile reports the height its own icon
  and name need (`QuickActionTile`'s `onNaturalHeight`), not the height the grid gives it, so the row shrinks again when
  that name goes or the text gets smaller, and a tile that is removed no longer counts. Under Reduce Motion nothing scales or
  glides: the held tile follows the finger and the others change place at once.
- The arithmetic is in `reorder.ts` (plain functions, unit-tested; the ones that run during a drag are worklets).

## Rules these pieces follow

- Colours, sizes and durations come from the theme; the illustration's own constants (stars, glints, villas, the
  highlight) are in `skyGeometry.ts` with their mockup source.
- Text on a card is `text`, `lagoon` or `muted`; icons on a tint use that tint's ink; the gauge fills are the inks
  (`tealInk`, `coralInk`, `danger`), not the brand teal, because the brand teal is too light on the grey track.
- Every control is at least 44 pt (the tiles and cards are far larger) with a role and a label; status is never colour
  alone (words in the labels, the tick, the en dash).
- Reanimated 4 for everything that moves except the digits of `CountUp`; `npm run check:worklets` is clean.

## Tests

`__tests__/` has a render and interaction test for each piece, in light and dark, plus: the Sky state at 06:00, 12:00 and
19:00 Maldives time and its minute and foreground re-checks (`Sky.test.tsx`, `useSkyState.test.ts`), the barrel
(`barrel.test.ts`: every name of every folder is exported from "@/ui", and nothing else), and the gallery entries.
Gesture tests drive the pan's own callbacks one step at a time (`fireGestureHandler` always plays a whole gesture), and
advance the fake clock by 0 ms after each step, because the fake timers hold back the microtask that `scheduleOnRN`
uses.
