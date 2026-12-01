# Settings: Email authentication

`/m/settings/email-authentication` (SET-10, SET-11). Needs `settings.email_auth` (role exactly Admin on the server: a Super Admin
may open Notifications but gets a 403 here, as on the website). See `../notifications/README.md` for the rules both screens
share and for the frame they use (`../notifications/components/Frame.tsx`).

The form: SMTP host, port, encryption (TLS | SSL | None as a Segmented control), username, password, from address, from name,
and "Save" in the bar. The rules are the website's: a host of letters, digits, dots and hyphens (no protocol, no path), a port
from 1 to 65535, a valid from address, a from name. The server stays the authority: its sentences are put under the field they
name.

- The password is write-only. The field is empty on open and after a save; the placeholder says "Saved · type to replace" when
  one is saved; empty on save means "keep the saved one" (the body leaves it out). The answer is kept in memory only.
- "Send test email" sends ONE email to the signed-in person's own address through the saved settings, so it is disabled with
  "Save your changes first." while the form is dirty. 429 says "Wait a minute before sending another test email."; a 502 or a
  409 shows the server's sentence.
- Offline disables every control.

`testing/portal.ts` is the fake portal of the tests (only tests import it).
