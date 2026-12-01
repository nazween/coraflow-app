# UI overlays

The layers that float over a screen: sheets, action sheets and `confirm()`, toasts with Undo, the floating action bar and
the floating tab bar. Everything is built from the theme and the primitives (`Glass`, `PressableScale`, `Button`, `Badge`,
`Icon`, `Text`). Messages and states that belong to a screen (banners, skeletons, empty and error cards) are in
`../feedback`.

| Export | What it is |
|---|---|
| `SheetHost` | Draws the open sheet, the open action sheet and the toast. Mounted once at the root. |
| `Sheet`, `useSheet()` | A panel that rises from the bottom: `<Sheet visible onClose title>` from a screen, or `useSheet().present(...)` from code. |
| `ActionSheet`, `confirm()` | A short list of choices; `confirm({title, message, confirmLabel, destructive})` resolves `true` or `false`. |
| `ToastHost`, `toast()` | `toast({message, tone, action, duration})`, `toast.undo(message, onUndo)`, `toast.dismiss()`. |
| `FloatingActionBar` | A glass bar with one or two `Button`s over the content of a detail screen. |
| `TabBar`, `TabBarView` | The floating tab bar. `TabBar` is the drop-in `tabBar` of expo-router's `Tabs`; `TabBarView` takes plain props. |
| `useScrollToTopOnTabPress`, `emitScrollToTop`, `onScrollToTop` | The "scroll to top" event of a tab that is pressed again. |
| `tabBarClearance()`, `tabBarBottom()`, `TAB_BAR_HEIGHT` ... | The measures that stack the tab bar, the toast and the action bar. |

Import by file path or from this folder's `index.ts` (the `src/ui` barrel is written later by F-APP-11). The gallery
entries are in `stories.tsx` (`stories`, and `overlayStories` from the index).

## Mounting the hosts (the app shell does this once)

```tsx
<GestureHandlerRootView style={{ flex: 1 }}>
  <ThemeProvider>
    <SheetHost>              {/* a safe area provider is above this: expo-router has one */}
      <ToastHost>
        <Slot />             {/* the navigator */}
      </ToastHost>
    </SheetHost>
  </ThemeProvider>
</GestureHandlerRootView>
```

- `SheetHost` and `ToastHost` both take optional `children`, and either may sit beside the app instead of around it.
  Wrapping is better: `SheetHost` then hides the whole app from screen readers on **both** platforms while a sheet is
  open (`accessibilityElementsHidden` and `importantForAccessibility`). Beside the app, only iOS hides what is behind
  (`accessibilityViewIsModal`); Android does not support that.
- The toast is always drawn by the `SheetHost`, after its sheets, so it shows **above** an open sheet. A `ToastHost` with no
  `SheetHost` (a story, a test) draws it itself. The `ToastHost` is where `bottomOffset` is set.
- `SheetHost` must be inside `GestureHandlerRootView` (the sheet's drag uses Gesture Handler). It also handles the Android
  back button: it closes the action sheet, then the sheet, and swallows the press while either is open.
- A sheet opened with no `SheetHost` logs one development warning instead of failing silently.

## Sheet

```tsx
const reject = useRef<View>(null);
<PressableScale ref={reject} accessibilityLabel="Reject" onPress={() => setOpen(true)} />
<Sheet visible={open} onClose={() => setOpen(false)} title="Reject this exit pass?" subtitle="..." opener={reject}>
  ...content...
</Sheet>
```

- **Detents.** `"fit"` is as tall as the content (never more than the screen) and `"large"` is the full height under the status
  bar. Default `['fit', 'large']`, opening on `fit`; `detents={['fit']}` or `['large']` stops the resizing. The grabber
  toggles between them on a tap, and is an adjustable control for VoiceOver (increment and decrement).
- **Closing.** Swipe down (100 pt below the lowest detent, or a flick faster than 0.9 pt/ms), tap the scrim, the close button,
  the VoiceOver escape gesture, or Android back. Pulling down on the content closes it only from the very top of the scroll.
  `onClose` runs when the person closes it, and also when another sheet pushes it out. Setting `visible` to false yourself
  closes it without calling `onClose`. `dismissible={false}` turns all of that off (and hides the close button) for a step
  the person must finish; the sheet springs back when dragged.
- **One at a time.** Opening a sheet pushes the open one out (its `onClose` runs, so an owner that tracks `visible` never
  keeps a sheet that is gone) and clears the toast. An action sheet rises above a sheet without closing it.
- **Focus.** When it has risen, VoiceOver focus goes to the title (no title: the grabber when it can resize, else the close
  button). When it closes, focus goes back to `opener`, a ref to the control that opened it. Without `opener` the system
  chooses where focus lands, so pass it.
- **Keyboard.** The sheet lifts by the keyboard's height as far as the top allows, and is shortened by the same height, so
  its content always ends above the keyboard; what does not fit scrolls. Verify on an Android device (see "Not checked here").
- **Leaving.** During its 400 ms exit a sheet takes no touches: the app behind is usable at once and nothing in the sheet
  can be pressed twice.
- **Content.** The host renders it, so React context that only your screen provides (a form provider) does not reach it:
  put the provider inside the `Sheet`'s children. Context from the root (theme, auth, queries) does. The owner may
  re-render freely; the sheet shows the new content.
- **Inside the content**, `useSheet()` gives `dismiss()` and `snapTo('large')` for that sheet.
- **Reduce Motion.** The sheet does not travel: it appears and leaves with a fade. **Reduce Transparency**: `Glass` makes it
  an opaque card colour.

## ActionSheet and confirm()

`confirm()` always settles: Cancel, the scrim, the back button, the VoiceOver escape and another `confirm()` opening on top
all resolve `false`.

```ts
if (await confirm({ title: 'Delete this post?', confirmLabel: 'Delete', destructive: true, opener: ref })) { ... }
```

The rows are the mockup's (58 pt, 19 pt text, sky ink, red when destructive, a separate Cancel card). They are built on
`PressableScale` and `Text`, not on `Button`: a `Button` has a fill, and an iOS action sheet row does not. A destructive row
presses to `pressedCard`, never to `pressed`, because red on `pressed` is below 4.5:1 in light.
A declarative `<ActionSheet visible onClose actions>` exists for a list of choices; its `onClose` also runs after an action.
An action runs once: from the first press, the action sheet takes no more touches while it leaves. When it has risen,
VoiceOver focus goes to its title or message, else to the first action.

## Toast

One toast at a time (a new one replaces the old one, which hears `onDismiss('replaced')`). Opening a sheet clears it
(`'sheet'`). Default time 4 s, or 5 s when it has an action: that is the **Undo window** of plan section 9.5, so
`toast.undo('Approved', undo)` pairs with the outbox's `notBefore`. `duration: 0` keeps a toast until it is replaced.
`onDismiss(reason)` says why it went: `'timeout' | 'action' | 'manual' | 'replaced' | 'sheet'`. The action runs at most
once, and only while its toast is on screen: a press during the fade after a timeout, or a second tap, does nothing.

Each toast is announced with `AccessibilityInfo.announceForAccessibility` on both platforms. No live region is added on
top, because Android would say it twice. A screen reader inside a modal sheet does not reach a toast's Undo button (the
sheet is the modal view) but still hears the announcement.

It sits 20 pt above the tab bar (108 pt from the bottom on a phone with a home indicator, as the mockup). Pass
`bottomOffset` to `ToastHost` where there is no tab bar.

## TabBar

```tsx
<Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
  <Tabs.Screen name="home" options={{ title: 'Home' }} />
  <Tabs.Screen name="feed" options={{ title: 'Feed' }} />
  <Tabs.Screen name="apps" options={{ title: 'Apps' }} />
  <Tabs.Screen name="inbox" options={{ title: 'Inbox', tabBarBadge: inboxCount }} />
  <Tabs.Screen name="me" options={{ title: 'Me' }} />
</Tabs>
```

- The icon comes from the route name (`TAB_ICONS`: `home`, `feed`, `apps`, `inbox`, `me`; the filled `-f` icon for the
  current tab), the label from `options.title` (or a string `tabBarLabel`), the badge from `options.tabBarBadge`.
- Pressing a tab sends React Navigation's `tabPress` (a screen may cancel it) and navigates. **Pressing the current tab does
  not navigate: it sends `tabPress` for the navigator and the "scroll to top" event** for that tab. A scrolling screen
  listens with `useScrollToTopOnTabPress('feed', listRef)` (ScrollView, FlatList and FlashList refs work, animated unless
  Reduce Motion is on). React Navigation's own `useScrollToTop` also works, because the same `tabPress` is sent.
- The lens slides under the current tab in 340 ms (it jumps under Reduce Motion), and a pressed tab blooms in sky tint.
- **Labels never truncate.** When the widest label would not fit its tab at the phone's text size (the label's size is
  capped at 1.6 times), all labels are hidden together; the icons stay and every tab keeps its accessibility label,
  which includes the badge ("Inbox, 4 new"). On a 393 pt phone the labels fit even at the largest size.
- The bar floats over the screens (`position: absolute`), so a scrolling screen pads its bottom by
  `tabBarClearance(insets.bottom)`.

## FloatingActionBar

`<FloatingActionBar secondary={{label, onPress}} primary={{label, onPress, loading, disabled}} />`: a glass bar 12 pt in from
the sides and 28 pt above the bottom, the right button 1.45 times as wide as the left, coral with black ink by default.
Each action takes `variant`, `icon`, `loading`, `loadingLabel` and `disabled` and is a `Button`. The wave B ApproveBar,
with its morph into a check, is a separate component built on the same glass.

## Decisions worth knowing

- Stores, not context. `toast()`, `confirm()` and `useSheet().present()` work from any function because the open entries
  live in small stores (`store.ts`, `overlayStore.ts`, `toast.ts`) that the hosts read.
- `useSheet()` follows only "is a sheet open", not the whole store. A screen that renders a `Sheet` also calls the hook, and the
  `Sheet` updates the store on every render: following the whole store makes that an endless loop (a test pins it).
- The sheet is as tall as the screen allows and is moved with a transform. It waits below the screen until its content has
  been measured, then rises to fit it. This is the fix the design review asked for (REVIEW C2): "fit" is content plus the
  safe area, not a fixed 460 pt.
- Both layers drop `accessibilityViewIsModal` as soon as they start to leave, so the screen is readable again before focus
  returns. When an action sheet is open above a sheet, only the action sheet is modal.
- `Text` and icons on the toast use white (`TOAST_INK`), which holds 4.5:1 on the lagoon in light and on the lifted blue-grey
  in dark; the Undo label is sky on its sky wash (`toastAction`).

## Not checked here (needs a phone)

- Liquid Glass on an iOS 26 device next to the other surfaces; the sheet's edge and shadow.
- The keyboard lift on Android with edge-to-edge (`Keyboard` events report the height; confirm the window does not also
  resize), and on iOS with the QuickType bar and the emoji keyboard.
- VoiceOver and TalkBack: reading order inside a sheet, focus landing on the title and returning to the opener, the escape
  gesture, the adjustable grabber.
- The feel of the drag: the close thresholds and flick speeds are the mockup's, not tuned on a device.

## Tests

`testing.tsx` has `renderWithHosts(ui, options)` and `withHosts(ui, options)` (a `ThemeProvider` with every setting forced,
plus the two hosts; `wrap: true` puts the app inside the `SheetHost` as the shell does), `resetAllOverlays()` for `afterEach`,
and `advance(ms)` for fake timers. Screen tests that open a sheet, `confirm()` or a toast use them. Under Jest the iOS
`BackHandler` does nothing and `Keyboard` has no `emit`: take the listener with `jest.spyOn(BackHandler, 'addEventListener')`
or `jest.spyOn(Keyboard, 'addListener')` and call it (see `__tests__/Sheet.test.tsx`). `findNodeHandle` finds nothing in a
test renderer: spy on `react-native/Libraries/ReactNative/RendererProxy` as that test does.
