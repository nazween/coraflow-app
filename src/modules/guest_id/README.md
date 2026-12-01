# guest_id

Guest ID for the people who hold the permission (parity rows GID-01 to GID-06, wave-D.md section 5.7): the in-house guests, the
occupancy and the ID photos of the resort's guests, and the registration of the phone that may see them. The Admin side
(approve, reject, revoke) is the module `guest_id_devices`; the two never import each other and link by route.

Treat every byte as private: nothing is cached on disk, no screenshots, nothing in logs.

## Routes (`src/app/m/guest_id/`)

| Route | Screen | What it does |
|---|---|---|
| `/m/guest_id` | `GateScreen` | Reads `GET /guest-id/devices/me` and shows exactly one of Register, Enter code, Waiting, Refused, Guests. On a shared phone it says "Guest ID is not available on a shared phone" and calls nothing. Without `guest_id.access` it shows the no-access card and calls nothing |
| `/m/guest_id/register` | `RegisterRouteScreen` | The registration on its own route: "Register again" on the refused screen opens it. It applies the entry screen's gates (shared phone, `guest_id.access`), shows the form only for `no_device`, `rejected` or `revoked` (decided on the first answer) and sends an approved or pending phone to the entry screen. When the code is right it goes back to the entry screen |

| Server says | Screen |
|---|---|
| `no_device` | Register: the consent text, a "Phone name" field filled from the phone's model, an agreement check, "Send code" |
| `pending`, email not verified | Enter code: six `OtpBoxes`. Wrong code shows the portal's field error; an expired code offers "Start again" (DELETE the registration, forget the secret, back to the form); 429 shows "Too many tries. Wait 10 minutes." |
| `pending`, email verified | Waiting: refreshed by a `guest_id` notice (the manifest's `onNotice`) and every 15 s while the screen is visible and the app is active; moves to Guests by itself when the status becomes `approved`. "Check now" asks at once |
| `rejected`, `revoked` | Refused: "Register again" |
| `approved` | Guests: date stepper, occupancy card (count-up numerals), search by name or room, one row per room, a sheet with each guest's ID photo |

An Admin (`guest_id_devices.access`) also sees the row "Devices waiting for approval" in every state, including on a phone with
no registration of its own (an Admin may only approve other people's phones). A Super Admin, who has no `guest_id.access`, sees
the no-access card and that row.

## The device secret

- Issued once, in the answer of `POST /guest-id/devices` (`device_secret`, 64 characters). It is the value the website keeps in a
  one-year cookie.
- Kept only in the secure store, under `guestIdDevice.<STAFFID>` (`deviceSecret.ts`). It survives an ordinary sign-out and is
  useless without that person's sign-in. It is read from the store at the moment of a request: it is in no query key, no cached
  answer, no log and no error.
- Sent as `X-GuestId-Device` through the per-request `headers` option of the API client, and **only** on requests whose path starts
  with `/guest-id/` (`deviceHeaders`). Registration sends none (there is no secret yet, and an old one belongs to a refused phone).
- Photos are loaded by `expo-image` with `{uri, headers: await authHeaders({'X-GuestId-Device': secret})}` and
  `cachePolicy="none"` (`photoSource` in `api.ts`).
- Not offered on a shared phone (`useIsSharedDevice()`).

## Privacy rules the code keeps

- `persist: false` in the manifest, `meta.persist: false` and `gcTime: 0` on every query (`hooks.ts`), and the guests screen removes
  everything under `['guest_id', 'data']` when it unmounts. Only the day on screen is in memory. The query layer also refuses the
  `guest_id` module whatever a caller passes (`ALWAYS_NO_PERSIST`).
- `usePreventScreenCapture` with a key of its own on the gate, the guests screen and the guest sheet.
- A solid cover (`PrivacyCover`) hides the screen, and the open sheet, whenever `AppState` is not `active`.
- Photo records (the whole remote photo list, asked for with `date=all` as the website does) are loaded when the first sheet opens,
  and dropped with the screen.
- A 403 with reason `device_required`, `device_pending` or `device_revoked` on a data call puts the matching state into the device
  query, so the gate returns to Register, Waiting or Refused at once.

## Reading the remote payload (`schemas.ts`)

The guest, occupancy and photo payloads come from a remote system whose contract is not in this repository. The schemas are
tolerant: every field optional, a wrong type is "missing", arrays default to empty, and both the website's names (`departureDate`,
`firstName`, `vipCode`, `occupiedRooms`, `room_no`, `guest_name`) and the portal's snake_case ones are read. A missing value shows as
"—".

The website's rules are kept: a guest who leaves on the shown day is not in the house, a checked-out guest counts only for a past
day, rooms are grouped, the highest VIP level of the room wins, and a photo is found by day + room + name, then room + name on any
day, then name alone. A guest with no room is a row of its own.

## Files

`module.ts` (manifest) · `keys.ts` · `schemas.ts` · `api.ts` · `deviceSecret.ts` · `hooks.ts` · `errors.ts` · `format.ts` ·
`navigation.ts` · `components/` (`ConsentText`, `OccupancyCard`, `GuestRow`, `GuestSheet`, `GuestPhoto`, `PrivacyCover`,
`DateStepper`, `CenteredPanel`, `GateFrame`, `DevicesRow`) · `screens/` (`GateScreen`, `RegisterScreen`, `WaitingScreen`,
`RefusedScreen`, `GuestsScreen`) · `testing/portal.ts` (a stand-in for the portal's endpoints, tests only) · `__tests__/`.

## Notes for whoever changes it

- **A lost answer to the registration** leaves a pending row on the portal and no secret on the phone. The phone then sees
  `no_device` and can register again; at two registrations the portal answers 409 `device_limit` and only an Admin's reject frees
  a place. The portal also allows five registrations per person per hour (429).
- **Shared-device wipe.** The secure store cannot list its keys, so "End shift" does not delete `guestIdDevice.*` secrets. They are
  useless on a shared phone (Guest ID is not offered there, and the portal accepts the secret only for the person it was issued
  to). If the owner wants them gone, the shell's wipe hook can call `clearDeviceSecret` for the staff IDs it knows.
- **Rooms or guests.** The list shows one row per room, as the website's cards do, and the sheet shows each guest of the room.
- **Agreement check.** The portal records the consent when it registers the phone, so the app asks for it first (the website has an
  explicit check, and so does the app).
- **Dates** are shown in Maldives time and compared as text (`YYYY-MM-DD`), as the remote writes them; text that is not a date is
  shown as it was sent.

## Checked on a phone? Not yet

The cover in the app switcher, the blocked screenshots on both platforms, photos behind the real portal (headers, 404 for a missing
path, large images), the count-up and the keyboard on the registration form can only be judged on a device.
