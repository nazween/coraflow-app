# UI display components

The small parts that say what a row is about: an icon on a tint, a status capsule, a person's picture. They use the
theme, the primitives (`@/ui/primitives/<Name>`) and the icon set, and nothing from `src/ui/layout`, so the layout
folder can import them without a cycle. Until `src/ui/index.ts` exists (F-APP-11), import by file path or from this
folder's `index.ts`. The gallery's stories are in `./stories`, also exported from the index as `displayStories`.

```tsx
import { Avatar, IconCircle, Pill } from '@/ui/display';

<IconCircle icon="exit" tone="sand" />
<Pill tone="teal" icon="check" label="Connected" />
<Avatar name="Alex Example" size={64} ring />
```

| Export | What it is |
|---|---|
| `IconCircle` | A 36 pt rounded square (`size="lg"`: 52 pt and round) with an icon. Tones `sand`, `sky`, `fill` (default) and `teal`. Hidden from screen readers unless it has an `accessibilityLabel`. |
| `Pill` | A status capsule of an icon **and** a word (both required: a status is never colour alone). Tones `teal`, `sky`, `grey` (default), `coral`, `danger`, `lagoon`. At least 26 pt high; a long word wraps. |
| `Avatar` | A round picture with initials as the fallback. Sizes 44, 64 and 76. `name` (initials and a stable tone), `initials`, `uri`, `tone`, `ring`. |
| `initialsOf(name)`, `avatarToneFor(name)` | The pure helpers behind the Avatar. |

## Rules these files keep

- **Colour pairs.** Every tone pairs an ink with a fill that `src/ui/theme/pairs.ts` holds at 4.5:1 in both schemes
  (coralInk on sand, skyInk on skyTint, lagoon on fill, tealInk on tealTint, and for pills also muted on fill, coralInk
  on coralTint, danger on dangerTint, lagoon on lagoonTint; for avatars lagoon on pinkTint). The tests check each pair.
- **Rings take no space.** The mockup draws the sand circle's ring and the danger pill's ring as inset shadows. Here
  they are a 1 pt border; the pill's padding is reduced by that 1 pt in every tone, so all pills are the same size.
- **Text scales.** The pill's word and the initials follow the user's text size. The initials stop at 1.2 so that they
  stay in the circle.
- **Avatar ring.** The mockup's ring is 3 pt of coral-to-pink gradient with a 3 pt white shadow on the avatar, which in
  CSS covers the whole gradient. Here the ring is really shown: 3 pt of gradient, then a 3 pt gap in the card colour, so a
  ring avatar is 12 pt wider and taller than its `size`. Check how it looks on the profile screen.
- **Pictures.** `uri` is drawn with expo-image. If it is empty, or fails to load, the initials show. When a new `uri` is
  given after a failure, it is tried again.

## Tests and gallery

`__tests__/` holds a render test per component in light and dark. `testing/` reads the colour an `Icon` drew
(`iconInk`, `iconCutout`, `iconShapes`), which the layout tests use too. `stories.tsx` exports `stories: Story[]`.
`withAlpha.ts` is an internal helper (a theme colour at a given opacity) used by the rings and by the NavBar's edge fade.
