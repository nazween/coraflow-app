# Home

The Home tab: the sky with the greeting, the bell, and the sections the server lays out for the person's role. The Admin
Home pieces (view-as, proposed cards, reorder, the WiFi sheet) are in `extras/` and have their own README.

## Pull to refresh: the sky fills the top

Task X-APP-07, from the owner's look at TestFlight build 209: pulling Home down showed a white strip with a grey spinner
above the evening sky. Now the pulled-down space is the hero's own sky. Task Y-APP-02, from the owner's look at build 210:
the sun and moon disc is gone; what shows is the sky itself with a small scene that fits the time of day.

| File | What it holds |
|---|---|
| `components/HomeScroller.tsx` | The scroll view of Home (`screen-scroll`) and its `RefreshControl`. Sits inside a `Screen` with `scroll="list"`. Resolves the sky and the scene from the phone's clock. |
| `components/PullSky.tsx` | The fill and the animated scene, drawn as the first children of the scrolled content, under the hero. Owns the clocks and the pass. |
| `components/SceneArt.tsx` | The drawings and their animated styles: `Cloud`, `Bird` (two wings), `Comet`, `Star`. Vector art (react-native-svg) in native views. |
| `components/pullScene.ts` | Which scene shows (`sceneFor`, `sceneAt`, `resolveScene`), what each is made of (`SCENES`) and its colours from the palette (`sceneLook`). Pure. |
| `components/pullMotion.ts` | The paths: cloud drift and parallax, the flock's crossing and wing beat, the comet's streak. Pure, with worklets. |
| `components/pullGeometry.ts` | The numbers of the pull: reveal, rise, pass distance, the stars. Pure, with worklets. |
| `components/HomeNavBar.tsx` | The standard `NavBar` with the scheme that reads on the sky while no glass bar is behind it. |

### The scene for the time of day

The hero's sky has three looks, and the evening one is split in two for the scene (Maldives time, from the phone's clock, looked
at each minute):

| Time | Sky | Scene |
|---|---|---|
| 05:30 to 10:59 | morning | Three soft clouds drifting; a flock of four seabirds crosses once per pull. |
| 11:00 to 16:59 | midday | Five white clouds at three distances (parallax), no birds. |
| 17:00 to 18:59 | evening | Sunset: three dusk clouds; a flock of three seabirds crosses once per pull. |
| 19:00 to 05:29 | evening | Night: the stars twinkle; a comet (bright head, tail drawn with an SVG linear gradient) streaks diagonally across once per pull, at a slightly random height and slope. |

There is no sun and no moon. Colours come from the palette of the sky that is showing (`sceneLook`), so the scene matches the hero
in both colour schemes: the clouds are the sun's light on white (morning, midday) or the dusk sky warmed by it (sunset), the birds
are the sky's ink (morning) or catch the last of the sun (sunset), the comet is the sky's ink with the halo's tint in its tail.
`__tests__/pullScene.test.ts` holds the greeting's ink at 4.5:1 over the most opaque cloud on every part of the sky the pull shows.

### How it works

- **The fill.** A solid block in the top colour of the sky that is showing (`theme.sky[name].sky.colors[0]`, the same in both
  colour schemes), 2000 pt tall, ending 2 pt under the hero's top edge. It lies above the content, so it is off screen at rest and
  while scrolling and never covers anything between the cards; the iOS bounce at the top shows it where the page background
  used to show. It is taller than the tallest iPad screen, so no pull can open a gap it does not cover. The hero's own gradient
  starts with the same colour, so the two meet without a seam. There is no white band at any distance.
- **The art.** A layer pinned to the top of the screen while Home is pulled, with the hero sliding down over it, so the pull
  uncovers the sky instead of stretching it. The scene fades in with the pull (every element's opacity follows the reveal) and
  rises `SCENE_RISE` (14 pt) into place as the space opens. The clouds and the birds keep to the first 56 pt (`SCENE_BAND`), which
  is what a refresh holds open; the comet's head stays in it until it has faded to a quarter (its drop is in points, a share of
  the band, so a wider screen gives a shallower slope, never a deeper drop); the stars reach lower for a deep pull.
- **All on the UI thread.** Each drawing is static vector art inside an `Animated.View`; only the view's translate, rotate and
  opacity change, from shared values, so a frame costs a few transform updates and no redraw. The clouds drift on one slow loop
  (5 minutes, whole laps per loop so it joins up; the far clouds make 3 laps, the near ones 8, which is the parallax), the stars
  twinkle on a 3.6 s loop, and the flock (3.6 s) or the comet (1.5 s) is a single pass.
- **Once per pull.** The pass sets off when the pull reaches `PULL_PASS` (40 pt, the sky more than half open), once for as long as
  the sky stays open; it is put away when the sky closes, so the next pull sends another. Its height (and the comet's slope) is
  rolled with `Math.random()` at that moment. The clouds start on a different part of their laps every pull.
- **While it loads.** `HomeScroller` tells `PullSky` when the refresh runs. The scene lifts a little (clouds up to 15 % more
  opaque, the stars flash deeper) and settles back (420 ms) when the refresh ends and the hero returns.
- **Nothing runs while the sky is closed.** The loops start when the pull begins and are cancelled when it ends; each pull starts
  them again from 0 (a cancelled animation keeps its value, and `withRepeat` loops from the value it started at).
- **The control stays.** The scroll view keeps its `RefreshControl`, which is what starts the refresh and what VoiceOver and
  Switch Control reach. On iOS its spinner takes the colour of the sky behind it (`tintColor` is the fill's colour), so the
  sky's own animation is what shows. On Android the over-scroll does not open a gap, so the control keeps its round button,
  in the sky's top colour with the sky's ink for the arc. The refresh itself is unchanged: `useHome().refresh` reads the
  summary and the Inbox counts again, and the spinner runs until both are back (or failed).
- **Reduce Motion.** A still scene with a fade: the clouds (morning, midday, sunset) or the stars (night) fade in with the pull
  and stay where they are; nothing drifts, twinkles, rises or loops, and there are no birds and no comet (they are not even
  mounted). The fill is not motion and stays.
- **Screen readers.** The fill and the art are hidden from them and take no touches.

### Tests and the clock

`HomeScroller` takes two props for tests that the app never sets: `skyName` (a fixed sky: the scene its middle hours stand for, so
a fixed evening is the night) and `now` (a fixed instant: it decides both the sky and the scene, so a test can ask for 17:30 or
19:00). Tests that look at the flock or the comet fix `Math.random` with `jest.spyOn`.

### The bar over the sky

The Home bar (`HomeNavBar`) is the standard `NavBar`. Over the sky, at rest and while the page is pulled, the title and the
bell are drawn in the colour scheme that reads on that sky (the light scheme's dark text on the morning and midday skies, the
dark scheme's light text on the evening one), whatever scheme the app is in. The moment the content scrolls past the bar's
threshold the bar takes the app's own scheme, which is what the glass is made of, so the glass never fades in (or out) in
the sky's scheme. On the way back to the top the app's scheme holds until the glass has faded out (one `duration.fade`),
then the ink goes back to the sky's. Nothing remounts when it flips.

### Needs a phone

The animation is tuned from numbers and tests, not from a device. On a phone, check on the first build after 210: the gap is the
sky colour at every pull distance on a small and a large iPhone; the clouds, the birds and the comet read in the first 56 pt (they
pass behind the clock, the Dynamic Island and the battery, and over the title row on a phone with a small top inset, where they
are thin and soft); the comet's streak and the flock's crossing are seen during a normal pull and refresh (they start 40 pt into
the pull, and the refresh holds the sky open for about as long as the read takes); 60 fps on a mid-range phone; and Reduce Motion
shows only the still scene and the fade. The constants to adjust are at the top of `components/pullGeometry.ts` and in
`components/pullMotion.ts`.

## Tests

`__tests__/pullGeometry.test.ts` (the pull, reveal, rise and the stars), `__tests__/pullScene.test.ts` (the scene for each sky and
minute of the day including the edge minutes, what each scene is made of, no sun or moon, the colours and their contrast),
`__tests__/pullMotion.test.ts` (the clouds' drift and parallax, the flock's crossing and wing beat, the comet's streak),
`__tests__/PullToRefresh.test.tsx` (the fill for each sky and scheme and every pull distance, the scene drawn for each time of day,
reveal and rise, the drift, the flock and the comet once per pull, nothing running at rest, the refresh control and its two reads,
Reduce Motion), `__tests__/HomeNavBar.test.tsx` (the bar's contrast on each sky in both schemes, the hand-over), and the "pull to
refresh" block of `__tests__/HomeScreen.test.tsx` (the whole screen, the error state, the same two reads).
