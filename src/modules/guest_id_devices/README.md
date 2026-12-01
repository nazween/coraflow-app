# guest_id_devices

The Admin list of phones that asked for Guest ID (parity rows GID-07 to GID-10, wave-D.md section 5.7). It needs
`guest_id_devices.access` (role `Admin` or `Super Admin` on the portal). The Guest ID module links here by route
(`/m/guest_id_devices`, from its row "Devices waiting for approval"); the two modules never import each other.

## Route (`src/app/m/guest_id_devices/`)

| Route | Screen | What it does |
|---|---|---|
| `/m/guest_id_devices` | `DevicesScreen` | Sections Pending, Approved, and Rejected and revoked. Each row shows the phone's name, "owner · department" and an e-mail pill ("Email verified" or "Not verified"); a closed row also says Rejected or Revoked. A row opens a sheet (`DeviceSheet`) with the details and the actions its state allows |

## Actions (all call the API directly; none uses the outbox)

| State | Actions |
|---|---|
| pending | **Approve** (grey, with the reason under it, while the owner has not verified the e-mail code or the phone is offline) and **Reject** (asks first) |
| approved | **Revoke** (asks first) |
| rejected, revoked | none; the sheet says that the owner can register the phone again |

- Writes need a connection: the controls are grey while offline, a banner says "Offline · devices can't be changed", and the saved
  list stays readable.
- A 409 (`not_pending`, `email_not_verified`, `not_approved`) refreshes the list and shows the portal's own sentence in a toast; the
  open sheet follows the refreshed device, so its buttons change. A 404 says the phone was already removed. Any other failure is a
  toast and an error haptic.
- A success replaces the row in the list at once, shows "Approved/Rejected/Revoked <name>", closes the sheet and refreshes the list.

## Privacy

- The answers carry no device secret and no e-mailed code (the portal never sends them, and the schema has no field for them).
- `persist: false` in the manifest and on the query; screenshots are blocked on the screen and on the sheet, each with a key of its
  own. No request of this module carries the `X-GuestId-Device` header (that header is for `/guest-id/` data calls only).

## Files

`module.ts` (manifest) · `keys.ts` · `schemas.ts` (the device schema, the sections, "owner · department") · `api.ts` ·
`hooks.ts` · `components/` (`DeviceRow`, `DeviceSheet`) · `screens/DevicesScreen.tsx` · `testing/portal.ts` (a stand-in for the
portal's four endpoints, tests only) · `__tests__/`.

## Checked on a phone? Not yet

The blocked screenshots, the confirm sheets above the detail sheet, and focus returning to the row after the sheet closes can only
be judged on a device.
