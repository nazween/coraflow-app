# UI layout components

The frame of a screen and the grouped-list pieces inside it, from the mockup's "Lagoon Glass" design (section 10 of the
master plan). They use the theme (`@/ui/theme`), the primitives (`@/ui/primitives/<Name>`), the icon set (`@/ui/Icon`)
and the display parts (`@/ui/display/<Name>`), and nothing else. Until `src/ui/index.ts` exists (F-APP-11), import
by file path or from this folder's `index.ts`. The gallery's stories are in `./stories`, also exported from the index as `layoutStories`.

```tsx
import { Card, Group, NavBar, Row, Screen, Section, TAB_BAR_CLEARANCE } from '@/ui/layout';

<Screen
  navBar={<NavBar title="Approvals" largeTitle trailing={{ icon: 'bell', label: 'Notifications, 3 unread', badge: 3, onPress: openInbox }} />}
  onRefresh={() => query.refetch()}
  bottomInset={TAB_BAR_CLEARANCE}
>
  <Group footer="These come from HR records.">
    <Section title="Needs you" aside="3 waiting">
      <Card>
        <Row icon="exit" iconTone="sand" title="3 exit passes waiting" subtitle="Today" trailing={<Badge count={3} />} onPress={open} />
        <Row icon="gate" iconTone="sand" title="1 gate pass" onPress={openGate} />
      </Card>
    </Section>
  </Group>
</Screen>
```

A screen whose list scrolls by itself (a FlashList, an Animated.FlatList) uses `scroll="list"`: the Screen pads only
the sides, the list runs under the bar and the tab bar, and pads its own content by the Screen's `contentInset`.

```tsx
<Screen scroll="list" navBar={<NavBar title="Inbox" largeTitle />} bottomInset={TAB_BAR_CLEARANCE}>
  <InboxList />
</Screen>

function InboxList() {
  const { scrollHandler, contentInset, navHeight } = useScreenScroll()!;
  return (
    <Animated.FlatList
      onScroll={scrollHandler}
      scrollEventThrottle={16}
      contentContainerStyle={{ paddingTop: contentInset.top, paddingBottom: contentInset.bottom }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} progressViewOffset={navHeight} />}
      ...
    />
  );
}
```

| Export | What it is |
|---|---|
| `Screen` | Background (`bg`), safe areas, an optional scroll with pull to refresh, and a slot for the NavBar. `navBar`, `scroll` (`true` scrolls, the default; `false` is a fixed, padded layout; `"list"` leaves the scrolling to a list), `onRefresh` (+ `refreshing`, only when the Screen scrolls), `edges`, `bottomInset`, `contentContainerStyle`, `style`, `scrollRef`. |
| `useScreenScroll()` | The Screen's `{ scrollY, scrollHandler, navHeight, contentInset }`, or `null` outside one. For a list that scrolls by itself (`scroll="list"`): pass `scrollHandler` as `onScroll` of an Animated scroller, pad its content by `contentInset.top` and `contentInset.bottom` (the bar or the top safe area; the bottom safe area plus `bottomInset`), and give its RefreshControl `progressViewOffset={navHeight}`. Do not use `scroll={false}` for a list: that body is already padded. |
| `NavBar` | `title`, `largeTitle`, `subtitle`, `leading`, `trailing`, `threshold`. See below. |
| `Section` | A heading (21 pt Roboto SemiBold, or `variant="small"` for the 13 pt capitals of a settings group) with an optional `aside` note or `action` button, and the content under it. |
| `Group` | The block a card sits in: 16 pt side margins, 26 pt below, and an optional `footer` note. |
| `Card` | The rounded card surface. It puts a `Separator` between its children (none for `padded`, which is for text and forms). |
| `Row` | A list row: `icon` + `iconTone` (or your own `leading`), `title`, `subtitle`, `value`, `trailing`, `chevron`, `onPress`, `disabled`, `destructive`. |
| `Separator` | The half-point line, inset 64 by default. For a FlashList, use it as the `ItemSeparatorComponent`. |

## How the pieces behave

- **NavBar and Screen work as a pair.** The NavBar is drawn over the content (zIndex 20, first in the tree so a screen
  reader reads it first) and tells the Screen how tall it is, so the first card starts under the title. The large title
  is drawn by the NavBar and moves with `scrollY` (it fades out over 44 pt). Once the content has scrolled past 60 pt
  (`threshold`) a glass layer fades in behind the buttons (200 ms) and, with a large title, the title appears in the
  middle of the bar. Both fades keep playing under Reduce Motion, because nothing travels. Outside a Screen, the NavBar
  is a plain bar in the layout, with no glass.
- **The title is a header, once, and it is the copy on screen.** With `largeTitle` the large copy is the header until
  the content scrolls past the threshold; then the bar's copy is the header and the large one is hidden from screen
  readers, and back again at the top. Without `largeTitle` the bar's copy is the header.
- **Touches.** At the top the bar lets touches through, except on its buttons, so a pull to refresh can start on the
  large title. Once the glass shows, the bar strip (status bar + 46 pt) takes the touches on it, as a native bar does,
  so a tap on its empty part does not press the row hidden under it.
- **The glass is `Glass variant="sheet"`** from the primitives, with no corners, no shadow and no hairline (design
  review M6: nothing is drawn under the buttons), plus an 18 pt fade from the page colour to clear below it. Where it is
  opaque (Android always, and Reduce Transparency) it is filled with the page colour (`bg`), the mockup's opaque
  fallback, so the bar and its fade are one colour with no band. On iOS it keeps the glass blur and fill.
- **NavBar actions.** `leading` and `trailing` take your own element, one `NavBarAction` or a list of them. An action
  is `{ icon, label, onPress, badge?, disabled? }`: a 44 pt round glass button with the icon in lagoon (the label is what
  a screen reader says, so put the count in it: "Notifications, 3 unread"). With no `icon` it is a text button in sky ink
  ("Mark all read"). For a richer button, pass the controls task's GlassButton as an element.
- **Row.** At least 58 pt high and taller as the text grows (no fixed height, no line limit). It is a button only
  with `onPress` or `onLongPress`; without them it is plain content whose title, subtitle and value are read as one piece.
  It turns grey while held (it does not shrink), is dimmed at half opacity when `disabled`, and a `destructive` row has a
  red title and presses to `pressedCard` (red on the grey `pressed` is 4.31:1 in light). A row that acts as a switch passes
  `accessibilityRole="switch"` and `accessibilityState`.
- **Separators belong to the Card.** Between two children it draws a `Separator` starting at 64 (aligned with the title
  after a 36 pt icon). A `Row` with no `icon` or `leading` gets 16. Any child can set `separatorInset` (a row with a 44 pt
  Avatar needs 72). List the rows directly: a Fragment counts as one child.
- **Pull to refresh.** `onRefresh` may return a promise; the spinner shows until it settles unless you pass `refreshing`.
  On Android the spinner starts below the NavBar.

## Decisions worth knowing

- The mockup's `.group` is `Group` and the heading above a card is `Section`, so a screen is `Group > Section > Card`.
  `Section` has the small capitals variant (`.sec-hs`) because most of the mockup's settings screens use it.
- `Screen` pads the top by the NavBar's height when there is a bar and by the safe-area top when there is not
  (in `scroll="list"` mode it leaves both to the list). A padding in `contentContainerStyle` (`padding`,
  `paddingHorizontal`, `paddingVertical` or an edge) is added to that room, resolved per edge as React Native does, so
  `{ paddingHorizontal: 16 }` keeps its 16 pt beside a landscape notch. A percentage padding is kept as it is. The
  NavBar reports an estimate before the first paint (`inset + 46`, plus the large title block at the default text size)
  and the measured height after it, so the content does not jump unless the text size is large.
- `NavBar` draws its own simple glass buttons only so that it works before and without the controls task's GlassButton.
- Every file is typed, uses only theme tokens (colours, sizes, durations), and has a render test in light and dark in
  `__tests__/`. The tests read icon colours through `@/ui/display/testing`.

## Checked on a device? Not yet

The glass, the blur and the pull-to-refresh spinner position can only be judged on a phone. Open the dev gallery's
"NavBar", "Screen" and "Screen with a list" stories on an iPhone (with and without iOS 26) and an Android phone, in light and dark, with the
largest text size, and with Reduce Transparency on.
