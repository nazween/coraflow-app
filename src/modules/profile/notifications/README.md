# Notifications & sounds (`src/modules/profile/notifications`)

The person's own say over their pushes (owner feedback on build 210, task Y-APP-05). Route `/m/profile/notifications`, opened from
the "Notifications & sounds" row in the Notifications card of the Me tab. Every account can open it, shared accounts included. It is
built on the portal contract of task Y-BE-01 (`docs/api/v1/push-preferences.md` in the portal repository).

This is not the admin screen at `/m/settings/notifications` (the WhatsApp gateway and the e-mail and exit-pass channels, which needs
`settings.access`). That module is not touched; its list styling is copied.

## The screen (`MyNotificationsScreen.tsx`)

| Section | What it shows | Where the value lives |
|---|---|---|
| This phone | **Push notifications**: "On", "Off in iPhone Settings" (iOS; "Off in Android Settings" on Android), "Not allowed yet". Next to it **Open Settings** (off in the phone's Settings) or **Allow** (never asked). | The system permission, read through `getPushPermission()` from `@/lib/push`, again each time the app returns to the foreground. |
| Sound | **Notification sound** switch. | Server `sound`. A copy is kept on the phone for the foreground handler. |
| Notify me about | One switch per group, with the server's labels and order. **General** is locked: "Always on (important notices)", read as "Important notices, always on". | Server `muted`. |
| App sounds | **Play a chime when the app opens**, on by default. | This phone only (`@/features/sound`). |
| Test | **Send a test notification**, then "Sent to 2 devices", "No devices registered on this account", a throttle sentence or "Couldn't send the test". | `POST /me/push-test`. |

"Allow" runs `registerForPush({ userId, askPermission: true })`: the system prompt for a person who has never been asked, then the
registration of this phone's token (the existing `register.ts`), then the status is read again.

The server-backed switches are dimmed offline (a note says why); the chime switch is local and always works. The push status and the
chime do not wait for the read of the server's answer. While that read is out there is a skeleton; if it fails there is an error state
with "Try again" and the rest of the screen stays.

## Saving (`usePreferencesEditor` in `hooks.ts`)

A flip shows at once and starts a 700 ms timer (`SAVE_DEBOUNCE_MS`); more flips restart it, so a burst is **one** `PUT
/me/push-preferences` with the final state. `muted` is always the whole list (the server replaces its list), in display order;
`sound` is sent only when it changed. One request is out at a time: flips made while it is out go in the next one, built on the newest
state. When a save fails every unsent flip is dropped, the switches spring back to the last answer the server gave (the cache never
holds an unconfirmed value), an error haptic plays and a toast says "Couldn't save. Check your connection." when no answer arrived,
"Try again in a minute." for a 429, and "Couldn't save. Try again." for any other refusal or server error. When it works the server's
answer replaces the cache. A flip that is still waiting is sent at once when the screen closes and when the app leaves the foreground.

Before a save goes out, and again when it has answered, the editor cancels any read of the settings that is still out
(`cancelQueries`). Such a read was sent before the save, so its answer would hold the settings from before it: without the cancel it
could land after the save's answer, spring a saved switch back, store the old sound copy, and make the next save's `muted` list
switch a group on again. A cancelled read stores nothing.

## Tolerant parsing (`schemas.ts`)

Every answer is parsed with zod `.catch` fallbacks: a flag of the wrong type is "on", a malformed row is dropped, and a **group the
app does not know is hidden** (the server may grow a new group before the app does). A hidden group that the server holds as muted
is remembered in `keptMuted` and sent back in `muted`, so a save from this screen never switches it on again. `general` is locked and
on whatever its row says. Only a body that is not an object is an error.

## The sound copy

After every GET and PUT the screen writes `rememberPushSound(sound)` (`src/lib/push/sound.ts`, user-scoped key `push.sound`, removed
by the sign-out wipe). The foreground handler of `src/lib/push/handlers.ts` reads it for `shouldPlaySound` (default on). Until the
screen has been opened once on this phone there is no copy, and the sound is on, which is also the server's default. A change made on
another phone is not known here until this screen is opened again (the server still decides what its pushes carry).

## Files

`MyNotificationsScreen.tsx` the screen · `hooks.ts` the read, the editor, the permission and the test push · `api.ts` the three calls ·
`schemas.ts` the zod schemas and `mutedKeys` · `keys.ts` the query key `['profile', 'push-preferences']` (memory only) · `copy.ts` the
words and the icon per group · `components/ToggleRow.tsx`, `components/PushStatusCard.tsx` · `testing/portal.ts` a fake of the three
portal routes.

## Tests

`__tests__/schemas.test.ts`, `api.test.ts` (the calls, the sound copy, the words of a test push), `MyNotificationsScreen.flow.test.tsx`
(the whole screen on the harness: the switches, the burst, the rollback, the permission rows, the chime, the test push, offline) and
`routes.test.tsx` (the route file and the Me row). The 700 ms debounce runs on real timers.

## Needs a phone (not provable in Jest)

* The system permission prompt, "Open Settings" and the return to the app on a real iPhone and Android phone.
* A push that arrives with sound off: no sound on iPhone, the `push-quiet` channel on Android (needs the portal task Y-BE-01 deployed).
* VoiceOver and TalkBack reading of the rows ("Tasks, switch, on").
