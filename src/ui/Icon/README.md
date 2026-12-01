# Icons

The 90 icons of the approved mockup's sprite, drawn with `react-native-svg` on a 24 x 24 grid.

```tsx
import { Icon, type IconName } from '@/ui/Icon';

<Icon name="chev-r" size={18} color={theme.color.chevron} strokeWidth="strong" />
```

- **Names** are the mockup's symbol ids without `i-`: `home`, `chev-r`, `check-circle`, `cloud-off` and so on. A name
  ending in `-f` is the filled twin used for the selected tab. `IconName` is the union of all of them, so an
  unknown name is a type error; `isIconName(string)` narrows a name that comes from data.
- **The 29 launcher icons** are in the set: `wifi exit gate buggy map ticket sparkle cal board bed book coins menu hk
  clip shield boat building tasks calcheck people briefcase chart starbubble trophy idcard gear lock history`.
- **Colour.** `color` is the icon colour (default: the theme's text colour). Filled icons cut their lines out in
  `cutoutColor` (default: the card colour), which should be the surface behind the icon. The Google mark keeps its
  four brand colours.
- **Stroke widths** are in grid units, so they scale with the icon. The default is the mockup's 1.75. The other
  widths the mockup uses are named in `iconStroke`: `art` 1.5, `tile` 1.6, `pill` 2, `strong` 2.2 (chevrons, toasts,
  timeline dots), `heavy` 2.4 (the remove-photo cross), `badge` 2.6. A shape that carries its own width (the cross of `x-circle`) keeps it.
- **Accessibility.** An icon is hidden from screen readers unless it has an `accessibilityLabel`. Put the label on
  the control that holds the icon.

## Adding an icon

Icons come from the mockup: add the `<symbol>` to the sprite in `design/mockups/a-lagoon-glass/index.html`, then copy
its shapes into `paths.ts` in the same form (`type`, geometry, and only the `fill`, `stroke`, `strokeWidth` and
`dash` that differ from the default). `__tests__/icons.test.tsx` reads the mockup and fails if the two disagree on
a name, a path or a width.
