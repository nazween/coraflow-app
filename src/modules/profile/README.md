# Profile module (`src/modules/profile`)

The Me tab and the full profile behind it (parity PROF-01 to PROF-07, AUTH-11, AUTH-17, AUTH-19). The manifest is `module.ts`; the
Sign-in and security screen has its own README in `security/`.

## The Me tab (`screens/MeScreen.tsx`), top to bottom

| Section | Component | Notes |
|---|---|---|
| name card | `NameCard` | Opens `/m/profile`. |
| How you sign in | `SigninSummary` | Built from the cached `me`; rows open the password or security screen. |
| **On this phone** | `PhoneSettings` | **Appearance** (`AppearanceRow`) always; **Face ID unlock** (`FaceIdRow`) only where the account has `me.biometric`, the phone has biometrics and the phone is not shared. |
| Notifications | `ChannelControl`, Notifications & sounds row | WhatsApp or Off. The row opens **Notifications & sounds** (`/m/profile/notifications`, `notifications/MyNotificationsScreen.tsx`, task Y-APP-05): push permission, the notification sound, one switch per group (General locked), the app-open chime (kept on this phone; the shell's `NavigationGate` plays it once per cold start) and a test push. |
| About | `LegalRows` | Privacy policy, Delete my account (web pages). |
| Sign out, version | `SignOutRow` | Not on a shared phone (the shell shows End shift). |

## Appearance (X-APP-01)

The person picks **System**, **Light** or **Dark** in Me > On this phone > Appearance. The row shows the current choice as its value
and opens a sheet with the one-line hint ("System follows your iPhone's setting") and the three choices as a checked list
(`AppearanceRow.tsx`: `AppearanceRow`, `AppearanceSheet`, `AppearanceOptions`). The sheet stays open after a tap so the person sees
the whole app change under it.

How it works (the logic is in `src/ui/theme/appearance.ts`, not here):

- The default is System: nothing is stored and the app follows the phone exactly as before.
- A choice is put in force at once. It is handed to `Appearance.setColorScheme` (React Native 0.86 spells "follow the phone"
  `'unspecified'`, not `null`), so the keyboard, native pickers and alerts follow, and it is also held in a small store that
  `ThemeProvider` reads, so every screen switches in the same render. The test-only `scheme` prop of `ThemeProvider` still wins.
- It is stored on this phone in the key-value item `device.appearance` (a `device.` name: no sign-out and no "End shift" wipe removes
  it) and is never sent to the server. Choosing System removes the item.
- The root layout (`src/app/_layout.tsx`) reads it at start-up and draws nothing until it has been applied, behind the splash
  screen, so there is no light-then-dark flash. A read that takes longer than 2 s gives up and starts on System.
- A screen reader hears "Appearance, Dark, selected"; each choice is a row of at least 58 pt that grows with the text size.

If a storage write fails the choice still applies until the app is closed, and a toast says so.

## Tests

`__tests__/Appearance.flow.test.tsx` covers the row, the sheet, the switch of the whole app, System again, the shared phone and the
wipe. The store and the provider are covered in `src/ui/theme/__tests__/appearance.test.tsx` and `RootLayout.test.tsx`.
