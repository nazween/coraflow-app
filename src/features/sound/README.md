# src/features/sound

The app's own sounds. Today that is one: a short, soft chime when the app opens. (The push sound is a different thing: the
server names `notification_sound`, and `src/lib/push` handles it.) Import from `@/features/sound`.

```ts
playAppOpenChimeOnce();     // the boot gate's call; at most once per cold start; never throws; never awaited
playAppOpenChime();         // the same sound now, for the preview when the person switches the chime on
useAppOpenChime();          // { enabled, loaded, change } for the "Play a chime when the app opens" switch
readAppOpenChime() / writeAppOpenChime(on)
```

## The chime

`assets/sounds/app_open.wav`: three bell-like notes (E5, A5, C#6), 0.85 s, 44.1 kHz, 16-bit, mono, loudest sample at -6 dBFS.
It is **made from nothing** by `scripts/make-sounds.mjs` (plain Node: a few sine partials per note, a raised-cosine attack, an
exponential decay, a fade at the end). No recording or outside file is used, so there is nothing to license. Run
`node scripts/make-sounds.mjs` to write it again (`--out <folder>` writes into another folder). The script never touches
`notification_sound.wav`.

It is a bundled JavaScript asset played with `expo-audio` (`createAudioPlayer`). It is **not** in the `expo-notifications`
`sounds` list of `app.config.ts`: that list is for push sounds, which the system plays from the app bundle.

## When it plays

`NavigationGate` calls `playAppOpenChimeOnce()` the first time it settles on a real destination (the same moment it releases the
splash screen): signed out, signed in, locked and so on. It does not play for the splash screen's own 20 s time limit, for a
return from the background, for the lock screen or for a sign-out: the gate asks once per run, and `chime.ts` takes its turn once
per JavaScript runtime as well (a new launch starts fresh). The turn is used up even when the chime is off or the sound failed, so
switching it on later in the same run does not play it at an odd moment.

It is skipped when the person has switched it off. It never blocks or delays boot: the gate does not await it, the audio module
is loaded only when the sound is needed (`native.ts` requires `expo-audio` inside its functions), and every failure (no native
module, no audio session, no asset) ends as the result `failed` and nothing else. A player that never reports its end is released
after 4 seconds.

## Silent switch and other audio

Before it plays, the audio session is set with `setAudioModeAsync`:

| Option | Value | Why |
|---|---|---|
| `playsInSilentMode` | `false` | The iPhone's silent switch (and Android's silent and vibrate ring modes) is honoured. On iOS this is the "ambient" category, which also mixes with other apps' audio. |
| `interruptionMode` | `mixWithOthers` | Music or a call that is playing is not paused or ducked. Android asks for no audio focus. |
| `allowsRecording`, `shouldPlayInBackground` | `false` | Nothing here records or plays in the background. |

When the mode cannot be set the chime is **not** played: a sound that might ignore the silent switch is worse than no sound.

## The setting

"Play a chime when the app opens" is on by default and lives on this phone only (the server knows nothing of it). It is stored
under `device.sound.appOpenChime`: a `device.` key, so no sign-out wipe removes it and the app can read it at launch before anyone
has signed in. The switch is in Me > Notifications & sounds (`src/modules/profile/notifications`). Switching it on plays the
chime once as a preview (which is silent on a phone that is on silent, like the chime itself).

## Files

`index.ts` public surface · `chime.ts` the logic · `preferences.ts` the stored choice · `useAppOpenChime.ts` the hook for the screen ·
`native.ts` the only file that imports `expo-audio` (and the key-value store) · `types.ts` the two ports (`ChimeAudioPort`,
`SoundStorage`).

## Tests

Every function takes an optional `Partial<ChimeDeps>` last argument; tests pass fakes, so no native module is needed
(`__tests__/chime.test.ts`). `__tests__/native.test.ts` runs the real port against a mocked `expo-audio` (the audio mode, the
asset, the release). `__tests__/make-sounds.test.ts` runs the generator into a temporary folder and checks the WAV header, the
length, the peak and the three notes. `resetChimeForTests()` puts the once-per-run state back to a fresh launch.

## Needs a phone (not provable in Jest)

* That the chime is audible on a real iPhone with the silent switch off, and silent with it on.
* That music playing in another app keeps playing, on iOS and Android.
* That it is soft and short enough to be pleasant: the file is judged by ear, and `scripts/make-sounds.mjs` is the place to change it.
