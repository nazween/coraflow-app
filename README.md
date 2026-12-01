# CoraFlow 3.0

> **About this public copy.** This is the open-source release of the CoraFlow staff app, under the
> [MIT licence](LICENSE). It is a snapshot of the app code. The internal `docs/` and `design/` folders are
> not included, so links to `docs/...` and `portal:...` below point to files that are not in this
> repository. The display font (Quiche Sans) is commercial and is not included: add your own
> `assets/fonts/QuicheSans-Medium.otf`, or change `src/ui/theme/fontAssets.ts`, before you build. The
> staff portal API the app talks to is a separate, private system.

The native staff app for Cora Cora Maldives. It replaces the older app, which was a web page in a wrapper.
It is an Expo SDK 57 / React Native 0.86 app (TypeScript strict, expo-router). It talks to the staff portal
over `/api/v1`. Change notices go through a Reverb relay. Push goes through Firebase Cloud Messaging.

- iOS bundle id `com.coracoraportal.staff`, Android package `com.coracoramaldives.coraflow`, version `3.0.0`.
  The iOS build number starts at 200 (CI adds the run number).
- The portal is a second repo, normally cloned beside this one (`itcora-cell/coracoraportal`, branch
  `coraflow3-api`). Paths in the handover that start with `portal:` are in that repo.

A new developer should read `docs/handover/README.md` first, then the pages in order.

## Prerequisites

- The Node version in `.nvmrc`, and npm. Do not use yarn or pnpm.
- A Mac with Xcode for `npm run ios`. This repo's day-to-day machines are not that Mac. TestFlight is built
  in CI. See Release.
- An Android SDK for `npm run android`. The store lane is not enabled yet.

Firebase files, `.env` files, keystores and signing keys are gitignored. Tests and typecheck do not need them.

## Run

```
npm ci
npm start            # Metro. Native modules mean a development build, not Expo Go.
npm run ios          # expo run:ios
npm run android      # expo run:android
```

`npm start`, `npm test` and `npm run typecheck` run `npm run gen:modules` first. That writes
`src/modules/index.gen.ts`. Do not edit the generated file.

`app.config.ts` is the only app config. There is no `app.json`.

| Variable | Effect |
| --- | --- |
| `GOOGLE_SERVICES_PLIST` | Path to the iOS Firebase plist. The fallback name is `GoogleService-Info.plist` in the repo root. |
| `GOOGLE_SERVICES_JSON` | Path to the Android Firebase file. The fallback name is `google-services.json` in the repo root. |
| `IOS_BUILD_NUMBER` | iOS `CFBundleVersion`, default `200` |
| `ANDROID_VERSION_CODE` | Android version code, default `4` |
| `EXPO_PUBLIC_HANDOFF_PROBE` | `1` includes the hand-off probe screen. Anything else leaves it out. |

The two `@react-native-firebase` config plugins are added only when a Firebase file is present. Without one,
config still evaluates, so typecheck, tests and the prebuild smoke need no secrets.

## Test

```
npm run typecheck       # tsc --noEmit
npm run lint            # expo lint
npm test                # jest
npm run check:worklets  # node scripts/check-worklets.cjs
npm run smoke:prebuild  # generates the iOS project with no secrets, then removes ios/
```

CI (`.github/workflows/ci.yml`) runs typecheck, lint, test and the worklets check on every push and pull
request. It uses the Node version in `.nvmrc`. It has no secrets.

Notes for new tests:

- `jest.setup.ts` mocks the native packages. Do not edit it for one test. Use `jest.mock()` in the test file.
  Secure store and async storage mocks are emptied after every test.
- `@testing-library/react-native`: `render` returns a promise. Write `await render(...)` and query through
  `screen`. Hidden elements are skipped unless the query passes `{ includeHiddenElements: true }`.
- A test that calls Skia factories starts with
  `/** @jest-environment <rootDir>/scripts/jest-environment-skia.js */`.
- Reanimated's Jest setup is already called from `jest.setup.ts`. `expect(view).toHaveAnimatedStyle(...)` works
  without more setup.
- Never use `runOnJS`. Call `scheduleOnRN` from `react-native-worklets`. The lint rule enforces this.
- Typed routes: `npm start` writes `.expo/types/router.d.ts` and `expo-env.d.ts`. Both are gitignored. If
  typecheck complains about a route that exists, delete those two files and run `npm start` again.

After you edit `docs/handover/`, run `node docs/handover/check-docs.mjs`. It checks paths, class names,
`@/` imports and `npm run` scripts named in those pages.

## Build

- **iOS, local, on a Mac:** `npx expo prebuild --platform ios`. On Windows the Expo CLI will not generate
  `ios/`. That is why `npm run smoke:prebuild` exists. React Native Firebase 27 needs dynamic frameworks
  (`useFrameworks: 'dynamic'` under `expo-build-properties` in `app.config.ts`). Its pod install refuses
  static linkage. Do not change it.
- **Android, local:** `npx expo prebuild --platform android` works without secrets.
- There is no `expo-updates` in this build (decision A4). There is no TLS pinning, no LiveKit, no WebRTC,
  no CallKit, no SSE, and no audio or video calls.

## Release

- **iOS to TestFlight** (internal testing only): `docs/runbooks/ios-release.md`. The workflow is
  `.github/workflows/ios-testflight.yml`. It calls `fastlane/Fastfile`. On a Mac the same lane is
  `bundle exec fastlane ios beta`. Signing facts are `docs/research/ios-signing-facts.md`.
- **Android to Play** is not enabled. `docs/runbooks/android-release.md` says what has to exist first.
  `fastlane android beta` stops unless `ANDROID_RELEASE_ENABLED` is `1`.
- **EAS Update** is not in the binary. `docs/runbooks/eas-update.md` says when it could be added. Do not
  publish an update against a build that does not contain the library.
- **Portal slices** (putting `/api/v1` on the live site) are the other repo: `portal:ops/coraflow/README.md`.
  The log of what actually shipped is `portal:ops/coraflow/deploy-log.md`.

## Where the other documents are

| What | Where |
| --- | --- |
| Handover, in reading order | `docs/handover/README.md` |
| Master plan | `docs/plans/00-master-plan.md` |
| Wave plans (modules, hooks, decisions taken while the owner was away) | `docs/plans/wave-A.md`, `docs/plans/wave-B.md`, `docs/plans/wave-C.md`, `docs/plans/wave-D.md` |
| One brief per task | `docs/plans/tasks/` |
| Follow-ups the build did not fix | `docs/plans/final-review-followups.md` |
| Research notes | `docs/research/` |
| Runbooks: portal slice deploy, rollback, relay, switches, iOS and Android release, EAS Update, the iOS release log | `docs/runbooks/` |
| QA checklists | `docs/qa/` |
| API reference | `portal:docs/coraflow-native/api-v1.md` |
| Parity matrix (a ticked row means done) | `portal:docs/coraflow-native/parity-matrix.md` |
| Relay install | `infra/relay/README.md` |
| Owner-approved mockups (reference only) | `design/mockups/` |

## Modules

Every feature is a module. `src/modules/<id>/module.ts` default-exports a manifest. The generator collects
them. Route files in `src/app/` stay thin. How to add one is `docs/handover/03-app.md`.

## The hand-off probe

A one-off check: does the portal session of the old store app survive in this app? Build with
`EXPO_PUBLIC_HANDOFF_PROBE=1`. The probe screen loads the portal home in a hidden web view that shares the
default cookie store, waits up to 8 seconds, and shows only "landed on /home", "landed on /login" or
"timed out", plus the app version and build. A failed load never counts as a landing. The web view is removed
when the result shows. It never shows the page, reads no page content, stores nothing and sends nothing.
Without the flag the probe route redirects home. The result belongs in `docs/research/handoff-probe.md`.
That note is still pending a tester phone.

## Assets

- `assets/icon.png` is the 1024 px iOS icon. `assets/adaptive-icon.png`, `assets/adaptive-icon-monochrome.png`,
  `assets/splash.png` and `assets/notification-icon.png` come from the same artwork.
- `assets/sounds/notification_sound.wav` is the push chime. The server names the sound `notification_sound`
  and the Android channel `push-notifications-channel`. `plugins/with-android-notification-sound.js` copies
  the file into Android `res/raw`.
- `assets/fonts/` holds `Mallory-Light.ttf`, `Mallory-Medium.ttf` and `QuicheSans-Medium.otf`. Family names
  are the file names without the extension. Licences are an open owner decision. See
  `docs/handover/08-known-gaps.md`.

## Design reference

`design/mockups/` holds the three HTML directions the owner chose from. Lagoon Glass was approved.

```
node design/mockups/serve.mjs
```

The server listens on `127.0.0.1` port `5730` only. Staff data in the mockups is made up.
