# Settings: Notifications, Gateway settings, Email authentication

Task D-APP-11 (wave D, section 5.8, rows SET-03 to SET-11). Two folders of the Settings module:

| Folder | Screens | Needs |
|---|---|---|
| `notifications/` | `/m/settings/notifications` (the WhatsApp connection card, CHANNELS, EXIT PASS, TOOLS and the test message sheet) and `/m/settings/notifications/gateway` | `settings.access` |
| `../email/` | `/m/settings/email-authentication` | `settings.email_auth` (role exactly Admin) |

The route files are thin: `src/app/m/settings/notifications/{index,gateway}.tsx` and `src/app/m/settings/email-authentication.tsx`.
The Settings manifest and top list belong to D-APP-10, which links to these routes by string. This module does not import
`../core/`: it has its own `api.ts`, `keys.ts` and `schemas.ts` in each folder, and the small frame (`components/Frame.tsx`) that
both screens use.

## The WhatsApp card

`waState.ts` is a pure state machine (no React, no timers) with a table test (`__tests__/waState.test.ts`). `hooks.ts`
(`useWhatsAppCard`) feeds it and runs the requests and timers; `components/WhatsAppCard.tsx` only draws.

States: Checking, Disconnected, Generating, Waiting for scan, Expired, Connected, Gateway offline, Not checked (the eight of
ADDITIONS.md 4.3), plus Turned off (the server says WhatsApp is switched off or has no key: there is nothing to connect).
Each is a Pill with an icon and a word, and the line under the buttons is a polite live region (an announcement by hand on iOS).

- Opening the screen reads the cached answer (`GET .../whatsapp`, no `fresh`). The status is kept under the query key
  `['settings', 'whatsapp']`, the same envelope the Settings top list keeps, so one fresh answer shows on both.
- "Check status" asks `fresh=1`. "Show QR code" POSTs `.../whatsapp/pair` and opens the panel with the gateway's picture (a data
  URI; anything that is not an image is refused). While the panel is open the status is asked with `fresh=1` every 5 seconds
  and the card turns Connected by itself (panel folds, success haptic, toast). After 60 seconds without a scan the code is
  marked expired and the button reads "Refresh QR code". The poll goes on for two more beats after expiry (a phone linked just
  after the minute is still noticed) and then stops until the next code. 429 says "Wait a minute before asking for another
  code"; that line stays through poll answers that change nothing and goes on the person's next tap, on Connected, Off or
  Offline, or after a minute. 502 shows Gateway offline.
- Nothing asks `fresh=1` except those two. A poll that fails or says "not connected yet" changes nothing: that is what
  waiting looks like.
- When asking again fails and the answer in memory is older than the server's 30-second memory, the card shows Gateway offline
  instead of the old state.

## Rules worth knowing

- **The test message is real.** `components/TestMessageSheet.tsx` sends it only when the person taps "Send test message", never
  by itself, never again by itself. One tap is one request (a second tap while it is out does nothing) and every request carries
  an Idempotency-Key. After an answer that does not prove nothing was sent (no answer, a timeout, 409
  `idempotency_in_progress`, any 5xx: `mayHaveBeenSent` in `api.ts`), a repeat of the same message goes under the same key, so
  the server replays its first answer, or says the first send is still running, instead of sending twice. A clear refusal (422,
  409 conflict, 429, 403) or another number or text gets a new key. The button is disabled with "Connect WhatsApp first." until the card says
  Connected.
- **No secret is ever read.** The gateway API key and the SMTP password are write-only: the fields are empty on open and after a
  save, the placeholder "Saved · type to replace" says one is saved, and an empty field leaves the saved value alone (it is left
  out of the body). The schemas have no place for a key or a password, so even a wrong server answer cannot reach the screen.
  The mail answer is not written to disk.
- **Switch groups send both booleans.** CHANNELS and EXIT PASS save as they are flipped, and each save sends both values of its
  group, built from the newest cache and run one after another. The settings are kept in memory only (`persist: false`), and
  the switches are locked while they are read again or when that read failed (a note says to pull down), so a flip never
  writes back an old value of the other switch. SMS is shown switched off and cannot be flipped.
- **Offline disables every control** (switches, both WhatsApp buttons, both tool rows, the form fields and Save); the values stay
  readable.
- **Send test email** goes to the signed-in person's own address through the SAVED settings, so it waits for a save when the form
  has unsaved changes. 429 says to wait a minute.

## Tests

`__tests__/`: the state machine table, schemas, api mappers, the screen flows on the fake portal (`testing/portal.ts`), the
pairing poll and expiry on fake timers (`WhatsAppPairing.flow.test.tsx`), the gateway form, and the routes through the real app.
`../email/__tests__/` has the same for the mail form.
