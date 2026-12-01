# Sign-in screens

The screens of a signed-out person (parity AUTH-01, AUTH-02, AUTH-06, AUTH-07, AUTH-08, AUTH-09). The route files in
`src/app/(auth)/` are thin: each renders one screen from this folder. After a sign-in **no screen navigates**: the
auth core changes the session and the shell (F-APP-18) moves on. The passkey, Google and Apple buttons are not here;
they live in `src/features/signin/methods` and reach the sign-in page through the slot below.

## The look: the website's sign-in page

Every screen here is the website's sign-in page (portal: `resources/views/auth/login.blade.php`) in React Native, since
the owner asked for the app to look the same as the web (TestFlight build 207 feedback):

- **The page.** A full-screen diagonal gradient, coral (`#F3955F`) at the top left corner through pink (`#F1A0C0`) to light
  blue (`#A0DBF8`) at the bottom right one: the page's `linear-gradient(135deg, ...)`. **Every screen draws its own**
  (`components/BrandBackdrop.tsx`, the first and lowest child of `BrandFrame`'s root), filling the screen edge to edge, so
  nothing opaque lies above it but the white card and the bar's two buttons. It is drawn inside the screen on purpose: on
  TestFlight build 209 it was drawn once behind the (auth) stack and a flat light grey page showed instead, because
  expo-router's native stack (react-native-screens 4.2x, `nativeContainerStyle`) paints its container with the navigation
  theme's `background` (the default is `rgb(242, 242, 242)`) above anything behind it; `contentStyle: transparent` only
  clears each screen's own layer. The constants are in `../brand.ts`, with every other colour and size of the page.
- **The frame** (`components/BrandFrame.tsx`, used through `components/AuthScreen.tsx`). The white Cora Cora Maldives logo
  (`assets/images/ccm-logo-white.png`, the portal's `ccmlogotransparent.png` cropped to its drawing) centred over a white
  card with a 16 radius and a soft shadow, the card's title and the line under it, and the copyright line at its foot
  ("© 2026 Cora Cora Maldives. All rights reserved."). The card is at most 448 pt wide (an iPad shows a card), the content
  scrolls and rises with the keyboard (`automaticallyAdjustKeyboardInsets` on iOS, the window resize on Android), safe
  areas are kept, and the logo is smaller on a phone shorter than 700 pt. A back arrow or "Sign out" sits over the gradient
  at the top when a screen asks for one.
- **The same in light and dark.** It is a brand page, like the website's: the gradient, the card and the ink do not follow
  the phone's scheme. The card holds a light `ThemeProvider` of its own (`LightScheme` in `BrandFrame`), so the kit's text
  and controls (the PIN pad, the fields of the forgot and forced screens) read dark on white too, and the sign-in page's own
  controls use the website's fixed greys. The status bar has dark icons. Nothing can read light-on-light (the near-invisible
  "Sign in" title of build 207): `brand.test.ts` checks every ink on its surface at 4.5:1 and `schemes.test.tsx` renders every
  screen in both schemes.
- **One deliberate difference: the button's label is black.** The website prints white on the coral-to-pink button, but the
  plan's rule is that coral never carries white text (2.3:1). The label is black (9.3:1 on coral). It is one constant
  (`BUTTON_INK`). The footer line is gray-500, not the website's lighter gray-400, for the same 4.5:1 reason.

## The routes

| Route | Screen | What it is |
|---|---|---|
| `/(auth)/sign-in` | `SignInScreen` | The website's sign-in page: "Welcome back", the Employee ID (a prefix chip and a number), a Password or PIN switch, "Remember me on this device", the gradient button, then the methods slot (the "or" row of Passkey, Google and Apple). Takes `reason` (pin_locked or pin_unavailable, a code only) and `staffId` params from the PIN screen; the server sentence for the reason is passed in memory by `components/handover.ts`, never in the URL. |
| `/(auth)/pin` | `PinScreen` | The quick unlock of a returning person, in the same card: avatar, "Welcome back, Name", dots, keypad, "Use password instead", and the Face ID key when the biometric lock is on. |
| `/(auth)/forgot` | `ForgotPasswordScreen` | Three steps on one screen: staff ID and channel (`ForgotRequestStep`), the 6-digit code (`ForgotCodeStep`), the new password (`ForgotPasswordStep`). |
| `/(auth)/forced-password` | `ForcedPasswordScreen` | The new password after a first sign-in or an admin reset. Cannot be dismissed. |
| `/(auth)/forced-pin` | `ForcedPinScreen` | The new PIN after a lock or reset. Cannot be dismissed. |

There is no `(auth)/index` route: it would claim `/` next to the shell's own `src/app/index.tsx`. The shell chooses
`/(auth)/pin` or `/(auth)/sign-in` itself; `AuthEntryScreen` (a `<Redirect>`) does that choice if it wants to render
it. The PIN screen also sends itself to the sign-in page when there is nobody to show.

The layout (`components/AuthLayout.tsx`, re-exported by `src/app/(auth)/_layout.tsx`) is a plain stack with no header and no
tab bar. It draws no gradient: each screen does. It does give the stack a navigation theme (`AUTH_NAVIGATION_THEME`) whose
`background` is the gradient's first colour, so the native container the stack paints is brand coral and never the library's
grey, even for a frame shown before a screen has drawn. The screens change with a fade, and the gradient is the same in each,
so it does not flicker. The two forced screens turn the swipe off. `__tests__/screens/gradient.test.tsx` renders all five
screens in both schemes and checks that the gradient is the lowest child of each root, fills the screen, and has no opaque
layer above it; `routes.test.tsx` checks the layout's theme.

## The slot for the other sign-in methods

```ts
import { setSigninMethodsComponent } from '@/features/signin/slots';
import SigninMethods from '@/features/signin/methods';

setSigninMethodsComponent(SigninMethods); // the shell, once, at start-up
```

`SignInScreen` renders whatever is registered under its form, gives it `onSignedIn` (so the Remember me choice follows a
passkey, Google or Apple sign-in too) and works with nothing registered. It never imports the methods folder. There is no
`src/features/signin/index.ts`; import from `slots` by file path. A method that the server has switched off, or that this
phone cannot run (no passkey support, Apple on Android), is not drawn and the row re-flows: see `methods/README.md`.

## The sign-in page

- **Employee ID** (`../employeeId.ts`, `components/EmployeeIdField.tsx`): the website's own rules, ported line for line. The
  chip offers CCM, TGI, TP and Other ID (a menu in a modal, each row 44 pt). Under a prefix the number takes digits only;
  under Other ID letters only. A whole ID typed, pasted or filled in by a password manager sets the prefix by itself (`tgi9002`
  gives TGI and 9002; a word of four letters or more, such as a shared account, switches to Other ID). **What is sent is the
  two joined**, exactly as the website builds it: `CCM` + `9001` is `CCM9001`; under Other ID the letters as typed (not
  upper-cased: the server finds an account without regard to case). The number field is "Employee number" (under Other ID,
  "Employee ID") and the chip is "Employee ID prefix, CCM".
- **Password or PIN** (`components/ModeSwitch.tsx`): two tabs, "Password" and "PIN", on every personal phone (a shared phone has
  no PIN, so no switch). The website shows the switch only where the browser has a usable PIN; the app shows it always, so the
  first-install page matches the owner's screenshot, and a phone that holds no PIN yet says so under the PIN tab ("No PIN is
  set up on this phone yet. Sign in with your password once, then you can use a PIN here.") with "Use my password" instead of a
  field that cannot work. When the phone does hold the PIN of the person who signed in last (`getPinProfile()`), the PIN tab
  shows the PIN field (a shield icon, "At least 6 digits", digits only, 8 at most); the button then reads "Sign in with PIN" and
  stays off until the PIN has 6 digits. A locked PIN (the PIN screen or the server says `pin_locked`) shows a dimmed "PIN
  locked" tab and a warning, and the page goes back to the password. A wrong PIN says "Wrong PIN. N tries left." under the PIN
  field; `pin_unavailable` (no PIN for that ID on this phone, for example another ID was typed) goes back to the password with
  the server's sentence. "Forgot PIN?" goes to the password tab. The tabs are "Password sign-in" and "PIN sign-in" to a screen
  reader, so they are not mistaken for the fields.
- **Password**: a lock icon, an eye ("Show password" / "Hide password", 44 pt) and "Forgot password?" on the label row.
- **Calls**: `signInWithPassword({ staffId, password })` and `signInWithPin({ staffId, pin })` from the auth core, unchanged,
  with the joined ID. The request bodies, the error mapping (`components/errors.ts`) and the token handling are the app's own.
  The rules are zod schemas in `../schemas.ts` (`passwordSignInSchema`, `pinSignInSchema`); the form keeps its state in
  `useState` because the ID is two controls joined into one value.
- **Errors, in the card**: the server's 422 message for a field shows under that field (the Employee ID, the password, the PIN,
  with a red border and an alert icon); a lockout ("Too many tries. Try again in N minutes." from Retry-After), a lost
  connection or anything else shows in a red banner at the top of the card. Typed values are always kept. Messages are
  announced to a screen reader, and banners are alerts.

## Remember me on this device

The website's box keeps the browser signed in (Laravel's remember cookie). The app has no such thing to lengthen: its token
is one per phone, lives in the secure store until a sign-out, and belongs to the auth core, which this screen does not touch.
So the box means what people mean by "remember me" on a phone, **who they are** (`../remember.ts`):

| | What the phone keeps after a sign-out |
|---|---|
| **Ticked** (the default, as on the website) | The staff ID (the next sign-in starts with its prefix and number filled in), the name for the quick PIN screen and the PIN device secret. This is what the auth core has always kept after a normal sign-out, so nothing changes for a ticked box. |
| **Unticked** | Nothing about that person. The session is the same while it lasts. When it ends, for any reason (sign out, idle limit, a password changed on the web), the front door (`AuthEntryScreen`, which every sign-out passes through) deletes the staff ID, the name and the device secret of that ID **before** it asks the phone who to show. The next sign-in starts empty, with no PIN tab and no PIN screen. |

The choice is a single flag in the key-value store under `device.signin.keep` (a `device.` name, so a sign-out does not wipe it).
It is written only after a sign-in has worked, so a failed try never costs the remembered person their place, and it is removed
once the forgetting is done. Other people's PIN secrets on the same phone stay. It is written for a password, a PIN, a passkey,
Google and an Apple sign-in alike. One exception: a sign-in that ends through the forgot-password flow (the new password set
with the code sent by WhatsApp or e-mail, `acceptLogin` with `otp_reset`) does not write it, because that flow starts on its own screen and does
not carry the box. Such a sign-in keeps the person, as a ticked box does (the default, and what the auth core has always done);
an unticked box is honoured again from the next ordinary sign-in. On a shared phone (the gate phone) the box is not shown: the auth core keeps nobody there.
`remember.test.ts` walks both columns through the real storage and the real wipe.

## Rules the screens keep

- **Errors** (`components/errors.ts`): the server's 422 `fields` show under the matching field; a 429 shows "Too many tries.
  Try again in N minutes." from Retry-After; a lost connection shows the client's sentence. Typed values are always kept.
- **PIN screen**: only for a phone that holds the device secret of the last person to sign in and is not shared
  (`getPinProfile()`; otherwise it replaces itself with the sign-in page). A wrong PIN shakes the dots, says
  "Wrong PIN. N tries left." and empties them after 650 ms. `pin_locked` and `pin_unavailable` replace the screen with
  the sign-in page and show the server's sentence (kept in memory; the URL carries only the reason code, and an
  unknown code or a repeated parameter shows nothing). The dots say "PIN, N of 6 digits entered". The keypad is 294 pt
  wide and shrinks to fit a card narrower than that.
- **PIN length**: the server takes 6 to 8 digits and counts every wrong try toward a lock after five, so the pad does not
  send the first six digits of a longer PIN. With 6 or 7 digits it sends 800 ms after the last digit, with 8 at once; a
  seventh and eighth dot appear as needed. After a delete that leaves 6 or 7 digits it waits 2.5 s instead, and
  "Use password instead" or the Face ID key drop a half-typed PIN, so no try is spent unseen.
- **Return key**: every form ignores a second Return while its request is on its way.
- **Face ID key**: on the pad only when the biometric lock is on and the phone can do it. The server accepts nothing
  but a PIN, so the key confirms the owner and then asks for the PIN; it cannot sign in by itself.
- **Forgot password**: the same confirmation for every staff ID (the server's own sentence, or the same one built
  locally). "Send a new code" is allowed 30 seconds after the last one (a moment in time, so a sleeping app does not
  stretch it). A wrong code shakes the boxes and says so. An expired ticket goes back to the code step with the
  server's sentence and "Send a new code" ready. The password rule is the reset call's: 8 characters with an upper-case
  letter, a lower-case letter and a number. Success calls `acceptLogin(payload, "otp_reset")`.
- **Forced screens**: no back button, no swipe, the Android back button does nothing, "Sign out" over the gradient (it asks
  first if writes are still waiting). Password: at least 8 characters, confirmed, different from the current one. PIN: 6
  to 8 digits, not all one digit, not a run (a birth date is refused by the server under the PIN field). If the server
  asks for a recent full sign-in (403 `recent_auth_required`) a password field appears.

## Layout and accessibility

- Works from an iPhone SE (375 pt) to a Pro Max and on an iPad: the card scrolls above the keyboard, and the safe areas are
  respected. Nothing has a fixed height except the controls' minimums (fields 48, switch 50, method buttons 46, main button 52),
  so at the largest Dynamic Type size nothing is clipped; the method row wraps to two lines when its names no longer fit.
- Every control has a VoiceOver label: "Employee ID prefix, CCM", "Employee number", "Password", "Show password", "Remember me
  on this device" (a checkbox with its state), "Password sign-in" and "PIN sign-in" (tabs with their selected state), "Sign in
  with password", "Sign in with passkey", "Sign in with Google", "Sign in with Apple". Targets are 44 pt or more (the small
  "Forgot password?" link reaches it with its hit slop).
- The fields ask for the right keyboard and autofill (`username`, `current-password`, one-time code for the PIN), use the
  light keyboard that matches the white fields, and show no suggestions.

## Files

| File | What it is |
|---|---|
| `../brand.ts` | The website's gradient, greys and sizes as constants (`BRAND_GRADIENT`, `WEB`, `METRICS`, `BUTTON_INK`, `footerText`). |
| `../employeeId.ts` | The Employee ID rules: `stripEmployeeId`, `normaliseEmployeeId`, `combineEmployeeId`, `splitStaffId`, the prefixes. |
| `../remember.ts` | "Remember me": `recordRememberChoice`, `rememberedStaffId`, `forgetPersonUnlessRemembered`. |
| `../schemas.ts` | The zod schemas and the PIN rules (`passwordSignInSchema`, `pinSignInSchema`, `pinProblem`, `isEasyPin`, `cleanStaffId`). |
| `../recovery.ts` | `requestResetCode`, `verifyResetCode`, `resetPassword`: the three recovery calls, then `acceptLogin`. |
| `../slots.ts` | `setSigninMethodsComponent`, `useSigninMethodsComponent`, `getSigninMethodsComponent`. |
| `../components/` | `AuthLayout`, `BrandBackdrop` (the gradient, drawn by `BrandFrame`), `BrandFrame` and `AuthScreen` (gradient, logo, card, footer, bar), the page's controls (`EmployeeIdField`, `IconField`, `ModeSwitch`, `RememberRow`, `GradientButton`, `CardNotice`), `FormNotice`, `errors.ts`, `hooks.ts`, `SignOutAction.ts`, `testing.ts` (test helpers). |

## Tests and what is not checked on a phone

`../__tests__/screens/` has a file per screen, plus schemas, the Employee ID rules, Remember me, the brand constants (contrast),
the frame, recovery, errors, the slot, the routes and the layout, the gradient under every screen (`gradient.test.tsx`), and a
light/dark and Reduce Motion render of every screen.
The tests mock the auth functions and the API and use the real storage; they cannot see the native stack's own container, so
they cannot prove the gradient is visible on a phone (look at build 210 or later on an iPhone, light and dark), nor judge the card's shadow,
the fade between screens, the keyboard push, the shake or the Face ID prompt. Walk `docs/qa/foundation-checklist.md` on a
phone: both colour schemes, the largest text size, Reduce Motion and Reduce Transparency, VoiceOver and TalkBack on the sign-in
page, the PIN pad and the code boxes, and compare the sign-in page with the website's side by side.
