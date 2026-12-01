# Sign-in methods: passkey, Google, Apple

The optional ways to sign in, under the sign-in page's form (parity AUTH-03, AUTH-04, AUTH-05). The sign-in page and the PIN
screen are in `src/features/signin/screens`; this folder is only the three buttons and their flows.

```tsx
import SigninMethods from '@/features/signin/methods';

setSigninMethodsComponent(SigninMethods); // the shell (F-APP-18) registers it once; the screen renders the slot
<SigninMethods />                         // props are optional: { signin?, onSignedIn? }
```

| File | What it is |
|---|---|
| `index.tsx` | `SigninMethods` (default and named export): the "or" divider and one centred row of three equal logo-only buttons (Passkey, Google, Apple). Also `METHOD_BUTTON_SIZE`, `METHOD_GAP`, `APPLE_LOGO_SIZE`, `APPLE_LOGO_RATIO`, `PLAIN_LOOK`, `APPLE_LOOKS`. |
| `passkey.ts` | `signInWithPasskey()`, `classifyPasskeyError()`, `isPasskeyCancel()`, `PASSKEY_RP_ID`. |
| `google.ts` | `signInWithGoogle()`, `googleStartUrl()`, `codeFromReturnUrl()`, `GOOGLE_RETURN_URL`. |
| `apple.ts` | `signInWithApple()`, `createNonce()`, `hashNonce()`, `isAppleCancel()`. |
| `pkce.ts` | `createVerifier()` (64 url-safe characters), `challengeFor()` (43 characters), `toBase64Url()`. |
| `support.ts` | `isPasskeySupported()`, `isAppleAvailable()`: can this phone run the method at all. |
| `settings.ts` | `useSigninSwitches()`: the server's `settings.signin` switches, read once and kept five minutes; a failed read is retried every 30 s and on return to the foreground. |
| `request.ts` | What the flows share: the device block, `finishSignin()` (call, then `acceptLogin`), the sentences. |

## What shows

A button shows only when the server switch (`settings.signin.<method>`) is `true` **and** the phone can run it:
Apple only on iOS, the passkey only where `react-native-passkeys` says it is supported (on an iPhone also with Face ID
or Touch ID set up, because the native module refuses without it). All three switches are off until verified live, so
by default the component renders nothing. It also renders nothing on a phone in shared mode, and nothing (not even
the "or" divider) while no method is available. The component takes no props because the shell registers it as a slot:
it reads the public settings itself. A screen that already has them passes `signin`.

## Flows

Every flow answers a `SigninOutcome` and never throws: `signed_in`, `cancelled` (silent: the person closed the system
sheet or the browser) or `failed` with one sentence. The server's own sentence is used for its 400 and 422 refusals
(for example "no staff account is linked to this email"); a lost connection uses the API client's sentence; 404 means
the switch is off on the server; anything else gets the method's generic sentence. Every call sends the `device`
block and, when the phone holds one, the `device_secret` (so the server replaces this phone's trust row), and ends in
`acceptLogin(payload, method)` of `@/lib/auth`. Parked logouts are sent first (capped at four seconds).

- **Passkey:** `POST /auth/passkey/options` -> `Passkeys.get(options.publicKey)` -> `POST /auth/passkey
  {challenge_id, response, device}`. The portal's `PasskeyService` and the library speak the same JSON form
  (`PublicKeyCredential.toJSON()` in base64url), field for field, so the answer is sent back unchanged. The only gap is
  `rpId`, which the iOS module requires: the portal sends it, and `portal.coracoraresorts.com` is the fallback. A
  missing `type` (the portal requires it; the library always sends it) is filled in as `public-key`.
- **Google:** verifier and challenge (PKCE, S256) -> `WebBrowser.openAuthSessionAsync(<portal>/auth/app/google/start?challenge=...,
  'coraflow://signin')` -> `POST /auth/social/redeem {code, verifier, device}`. The verifier never leaves the phone
  before the redeem. On Android the browser result can say "dismiss" just before the deep link arrives, so the flow
  listens for the link for another 1.5 seconds before it takes the sign-in for a cancel.
- **Apple:** a random 64-character hex raw nonce; Apple gets its hex SHA-256 as the request nonce, the portal gets the
  raw nonce with the identity token: `POST /auth/apple {identity_token, nonce, device}`. Only the e-mail scope is asked.

## Look

Under the website's "or" divider (a gray hairline), inside the white sign-in card: up to three logo-only buttons in one
centred row, with no word printed on any of them. They are one component with one size, so they are equal by
construction: 56 pt wide, 56 pt high (square, as Apple's logo-only button always is), a 12 pt corner radius (a field's),
a 1 pt outline, 14 pt apart. 56 is well above the 44 pt minimum target. Each has an accessibility label ("Sign in with
Passkey", "Sign in with Google", "Sign in with Apple"); the picture inside is hidden from a screen reader.

| Button | Fill and outline | Picture |
|---|---|---|
| Passkey | white, gray `#747775` outline (the same in both schemes) | the app's key icon, 24 pt, dark ink |
| Google | the same | Google's four-colour G (the website's own artwork), 24 pt |
| Apple, light scheme | black fill, black outline | Apple's SF Symbol `apple.logo` through `SymbolView` (expo-symbols), white |
| Apple, dark scheme | white fill, black outline | the same symbol, black |

The Apple button follows Apple's logo-only guidance: the logo is Apple's own artwork (the SF Symbol, never a logo drawn by
hand), centred, 45% of the button's height, nothing else in it, and the button is black with a white logo or white with a
black one, no other colour. In the dark scheme the white button keeps a black outline (Apple's "white with outline" style),
because the card it sits on is white. The symbol draws only on iOS, which is the only place the Apple button shows.

**Which scheme.** The Apple button follows the scheme the person is using (their Appearance choice, else the phone), read in
the component itself. It does not use `useColorSchemeName()`: inside the sign-in card that hook always says "light",
because the card holds a light theme of its own.

**The row re-flows.** A method that is off on the server, or that the phone cannot run, is not drawn, and the others keep
their size and stay centred: three buttons, two or one, so no dead button is ever shown. There is no text to grow at the
largest text size, so the row never wraps in practice (it can only wrap on a card narrower than 196 pt, which no phone has).
While a method runs its button shows a spinner in the same ink and says "busy", and the other buttons are dimmed and
disabled. The Apple button is an ordinary pressable now, so it shows its own spinner; the white cover over the system
button is gone. A failure is one red banner under the row (an alert; announced with `announceForAccessibility` on iOS only,
because on Android the live region speaks it).

**What did not change.** The Apple flow (`apple.ts`, `AppleAuthentication.signInAsync`, the nonce, the identity token)
is as before; only the button's view changed. The button still shows only when `switches.apple && support.apple`.

The sign-in page gives the component an `onSignedIn` callback, so "Remember me on this device" follows a method sign-in too
(`../remember.ts`).

## Tests

`src/features/signin/__tests__/methods/`: the PKCE helper against the RFC 7636 vector, each flow with the native
modules and the API mocked, the visibility rules, the three equal logo buttons (`SymbolView` is mocked inside the test file, not in
the global setup) and the busy and error states of the component.
