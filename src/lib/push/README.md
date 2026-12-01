# src/lib/push

Push for the app: the FCM token, the device registration, foreground banners, the badge and tap routing. Import from
`@/lib/push`. Plan section 8 and decision A1 are the source of truth.

## One rule

**expo-notifications is the only library that presents notifications and reports taps.** React Native Firebase is
used for the FCM token alone (`getToken`, `onTokenRefresh`, `deleteToken`, `registerDeviceForRemoteMessages`,
`getAPNSToken`). Both libraries try to be the iOS notification-centre delegate, and two tap sources give a double
navigation, so no `onMessage`, `onNotificationOpenedApp`, `getInitialNotification` or background handler of
React Native Firebase is used anywhere (`__tests__/guards.test.ts` fails if one appears).

## What the shell calls

```ts
// Once at start-up (root layout). Returns { remove, ready }.
installPushHandlers({
  onOpen: (data) => { const link = resolveLink(data, deps); /* navigate, or setPendingLink when signed out */ },
  onForeground: () => { /* refresh the unread count */ },
});

// After sign-in, at launch when signed in, and on every return to the foreground. Cheap when nothing changed.
const result = await registerForPush({ userId });          // never throws; { status, registered, skipped, retryInMs, errorCode }

// Sign-out and "End shift", in this order, BEFORE the token is wiped (or pass { bearer } of the ended session):
await unregisterForPush();                                  // DELETE once, clears the badge and the tray
await resetPushToken();                                     // deleteToken(); the shell hands this to the auth core too

setBadge(unreadCount);                                      // app icon number; clearBadge() = setBadge(0)
const status = usePushStatus();                             // 'unknown' | 'registering' | 'registered' | 'denied' | 'failed'
```

`userId` is only compared with the last registration (so another person on the same phone registers again). It is
never sent anywhere and never logged. In shared-device mode registration still happens (the shared account's alerts);
"End shift" calls `unregisterForPush()` and `resetPushToken()`.

## registerForPush (register.ts, token.ts)

1. **Permission** (expo-notifications). The system prompt is shown only when the person has never been asked and
   `askPermission` is not `false`. **Denied is a normal state**: `pushStatus` is `denied`, nothing is retried and no
   timer runs. A later `registerForPush()` re-reads the permission without prompting, so a person who switches it on in
   the system settings is picked up when the app returns to the foreground. On Android the channel is created first
   (Android 13 and later show the prompt only once a channel exists).
2. **Token** (`getFcmToken`). If the "stale token" flag is set, `deleteToken()` (5 s cap) comes first and a failure
   stops here, so the previous person's token string can never be registered. On iOS: `registerDeviceForRemoteMessages()`,
   then wait up to 10 s for the APNs token, then `getToken()`. Android: `getToken()`.
3. **PUT /api/v1/devices/{deviceId}** `{push_token, platform, provider: "fcm", app_version, os_version}`. The device id
   is `getDeviceId()` from `@/lib/device`. The call is **skipped** when token, app version and person match the last
   successful registration and that registration is under a week old (`REREGISTER_AFTER_MS`; the week is a safety net in
   case the server switched the row off after a push to a dead token).
4. **Token refresh**: `onTokenRefresh` re-registers (the token differs, so the skip rule does not apply). The listener is
   installed once, after the first success, and removed on sign-out. On Android that event never fires
   (`plugins/with-android-push-owner.js` removes the service that fed it), so there `expo-notifications`'
   `addPushTokenListener` is installed alongside it: its Android token is the same FCM registration token, and a token
   that differs from the one registered last re-runs the registration after `PUSH_TOKEN_DEBOUNCE_MS` (2 s), which also
   swallows the replay expo sends when the listener is added. iOS keeps `onTokenRefresh` alone.
5. **Retries** for a failure that can pass (token trouble, no connection, timeout, 408, 429, any 5xx): 5 s, 30 s, 2 min,
   then every 10 min, until it works, the person signs out, or the permission turns out to be denied. A 401, 403, 404,
   409, 422 or 426 repeats on every try, so it is not retried (the auth core and the shell handle those). A retry never
   shows the permission prompt.

Registrations run one after another and identical overlapping calls share one run. Every waiting step checks a
generation counter, so a registration that is still running when the person signs out gives up quietly and is not
remembered.

## unregisterForPush and resetPushToken

`unregisterForPush()` calls `DELETE /api/v1/devices/{deviceId}` **once** with a 5 s cap and **never queues a retry**. A
later retry would carry the NEXT person's token and switch off the wrong row, or sign that person out on a 401 (the call
is also `silent`, so its own 401 signs nobody out). When it fails, the auth core's pending-logout replay, sent with the
ended session's own token, switches the row off on the server. It also stops the retries and the refresh listener,
forgets the last registration, clears the badge and dismisses the notifications still in the tray (they belong to the
person who left). A registration still on the wire is given up to 3 s to finish first, so the DELETE lands after its PUT.

`resetPushToken()` stops anything that could register the old person, forgets the last registration and calls
`deleteToken()` (5 s cap). When that fails (offline) it sets the **stale token flag**; the next `getFcmToken()` deletes
before it asks for a token. After it the phone is not registered: `registerForPush()` starts again.

## Taps and foreground (handlers.ts)

* Foreground: `setNotificationHandler` shows every notification as a banner, in the list, on both platforms
  (`shouldSetBadge` lets iOS apply the unread count the server puts in `aps.badge`). The sound follows the person's
  "Notification sound" choice: `shouldPlaySound` is the copy kept by `rememberPushSound` (see "The sound choice" below),
  and is on when there is none. `onForeground(data)` is called from `addNotificationReceivedListener`.
* Taps from any state call `onOpen(data)` **exactly once**: foreground and background through
  `addNotificationResponseReceivedListener`, a cold start through `getLastNotificationResponseAsync` (read once at
  install, then cleared). A guard by notification identifier drops a second report of one tap (the listener and the cold
  start can both deliver it). The last opened notification is also remembered across launches, so an Android relaunch
  that replays the same old notification does not open it twice. Only the plain tap counts; other actions are ignored.
* `data` is the push data object: `content.data`, else the iOS `trigger.payload` without `aps`, else the Android
  `trigger.remoteMessage.data`. It is untrusted text and goes straight to `resolveLink` from `@/lib/links`.
* `installPushHandlers` also creates the Android channel, and calling it again replaces the earlier install.

## Android channels (channels.ts)

Two channels, both created by `ensureAndroidChannel` (at start-up and before the permission prompt):

| Channel | Importance | Sound | Used for |
|---|---|---|---|
| `push-notifications-channel` ("Notifications") | high | `notification_sound` (the raw resource that `plugins/with-android-notification-sound.js` copies into the native project) | Every push. The portal names it, and the sound, in every push. |
| `push-quiet` ("Silent notifications") | default | none (`sound: null`) | The pushes the portal sends to a person who turned the sound off in "Notifications & sounds": it names this channel instead and leaves the sound out. Vibration is kept (same pattern as the first). |

Android fixes a channel's sound when the channel is created, which is why the quiet one is a second channel and not a change to
the first. The first channel still decides whether `ensureAndroidChannel` answers true; the quiet one is created right after it
and tried again on the next call when it fails.

## The sound choice (sound.ts) and the permission (permission.ts)

* `rememberPushSound(sound)` / `readPushSound()`: a copy of the server's `sound` value under the user-scoped key `push.sound`
  (the sign-out wipe removes it). "Notifications & sounds" writes it after every GET and PUT of `/me/push-preferences`; the
  foreground handler reads it for every notification that arrives while the app is open. Neither throws; the default is on.
* `getPushPermission()`: where the system permission stands (`granted`, `denied`, `undetermined`, or null when the phone cannot
  say), without ever showing the prompt. The prompt itself is `registerForPush({ userId, askPermission: true })`.

## Where things are stored (records.ts)

| Key | Scope | Holds |
|---|---|---|
| `push.registration` | user (cleared by the sign-out wipe) | fingerprint of the token (never the token), app version, person, time |
| `device.push.staleToken` | device (survives the wipe, on purpose) | `true` after a failed token delete |
| `device.push.lastOpened` | device | fingerprint of the last opened notification id |

No push token is logged anywhere or kept in storage in the clear, and no error message carries one (`PushError` has fixed
messages; native messages are dropped).

## Files

`index.ts` public surface · `register.ts` registerForPush, unregisterForPush · `token.ts` getFcmToken, resetPushToken ·
`handlers.ts` installPushHandlers, pushDataOf · `channels.ts` both Android channels · `sound.ts` the sound copy · `permission.ts`
getPushPermission · `badge.ts` · `status.ts` store and `usePushStatus` ·
`retry.ts` backoff and what is retryable · `records.ts` stored facts · `state.ts` run-time state and the generation
guard · `native.ts` the only file that imports expo-notifications, React Native Firebase, the API client and the device
helpers · `types.ts` · `testing/fakeDeps.ts` fakes for every port.

## Tests

Every function takes an optional `Partial<PushDeps>` last argument; tests pass the fakes of `testing/fakeDeps.ts`
(`createFakeDeps()`), so no native module is needed. `__tests__/native.test.ts` runs the real ports against the shared
mocks of `jest.setup.ts` and a fake fetch. `resetPushStateForTests()` (state.ts) and `resetPushHandlersForTests()`
(handlers.ts) put the run-time state back to a fresh launch.

## Needs a phone (not provable in Jest)

* iOS: that React Native Firebase's notification-centre delegate and expo-notifications' do not clash (F-CI-02 settles
  this), and that exactly one banner and one tap report arrive for a real FCM push.
* Android: that expo-notifications' `ExpoFirebaseMessagingService` is the active `MESSAGING_EVENT` service, so a push
  that arrives with the app open is shown as a banner; and that the `notification_sound` resource plays.
* Android: that a push that names `push-quiet` (sound off) shows without a sound and with the vibration, and that both channels
  are listed in the phone's notification settings for CoraFlow. iOS: that a push without `aps.sound` is silent.
* A cold start from a tap on each platform, and the badge after a push.
