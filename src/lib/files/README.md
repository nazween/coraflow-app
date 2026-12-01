# src/lib/files

Everything a module needs to move a file between the phone and the portal: download a PDF, XLSX or CSV and open
the share sheet, pick and shrink a photo, pick a document, and build the multipart part for an upload. Import from
`@/lib/files`. Plan sections 5.2 (errors) and 9.2 (the client) are the source of truth.

This folder does not import `@/lib/api` or the auth core. The bearer is an argument (`getToken`), and the one
thing that needs the shell, signing out on a 401, is a hook (`configureFiles`).

## downloadAndShare

```ts
import { downloadAndShare } from '@/lib/files';

try {
  await downloadAndShare({
    url: `${env.apiBase}/gate-passes/${id}/pdf`,   // or a path: '/gate-passes/7/pdf'
    fileName: `gate-pass-${id}.pdf`,
    mime: 'application/pdf',
    getToken: getAccessToken,                       // string | null, sync or async
    title: 'Gate pass',                             // Android chooser title (optional)
    onProgress: ({ fraction }) => setProgress(fraction), // optional; fraction is null when the size is unknown
    signal,                                         // optional AbortSignal
  });
} catch (error) {
  // error is a FileError: error.status, error.code, error.message (the server's own sentence)
  if (error.status === 404) showToast('This file is no longer on record.');
  else showToast(error.message);
}
```

What it does, in order:

1. Checks the URL. Only the portal origin may receive the bearer: an absolute URL must be on the app's API or web
   base (or on `baseUrl` when you pass one), a path starting with `/` is added to the API base, anything else is
   refused with `invalid_url` before the token is read. (The API client refuses full URLs for the same reason.)
2. Reads the token and fetches the file with `Authorization: Bearer`, `Accept: <mime>, application/json`, the
   shell's default headers (`configureFiles({headers})`) and any extra `headers` you pass (they replace a default
   of the same name). A caller or default header named Authorization or Accept, in any case, is dropped: those two
   are always ours, and no Authorization is sent at all when `getToken` gives nothing.
3. Writes it to `<cache>/downloads/<name>`. The name is cleaned (letters, digits, `.`, `_`, `-`; no folders, no
   leading dot, at most 80 characters, the extension of `mime` added when missing) and numbered
   (`report-2.pdf`) if another download of this run holds it (still running, or waiting for its delayed delete on
   Android, so the same report downloaded again within two minutes shows as `report-2.pdf`).
4. Opens the share sheet (`expo-sharing`) with the MIME type and the iOS type identifier.
5. Deletes the file. iOS: as soon as the sheet closes. Android: two minutes later (`deleteDelayMs`), because the
   chooser reports "done" while the chosen app may still be reading the file.

Resolves `{shared: true, fileName}`. It also resolves `{shared: false}` when the phone has no share sheet; the
file is deleted and nothing was shared, so show a message.

### Errors

Every failure is a `FileError`: the same fields and predicates as `ApiError` (`status`, `code`, `message`,
`fields`, `reason`, `retryAfter`, `isForbidden()`, `isNotFound()`, `isNetwork()`, ...) and the same `name`, so
`isApiError(error)` from `@/lib/api` recognises it too.

| Case | status | code |
|---|---|---|
| The server refused (non-2xx) with the envelope | as sent | `error.code` of the envelope; `message`, `fields`, `reason`, `Retry-After` and other keys kept |
| The server refused with something else (a proxy page, plain JSON) | as sent | the code plan 5.2 gives that status (`forbidden`, `not_found`, `server_error`, ...), a plain sentence |
| No answer (offline, dropped) | 0 | `network` |
| `signal` fired, or a sign-out wipe happened while the file was coming | 0 | `aborted` |
| URL not on the portal | 0 | `invalid_url` |
| The downloads folder could not be made | 0 | `storage_failed` |
| The share sheet would not open | 0 | `share_failed` |

The server's answer is read from the downloaded file (the body of a refused request is written there), only when
it is under 64 KB; the file is deleted either way. A 3xx that reaches the end is also a failure.

**401 and the shell.** The API client emits `auth:expired` on a 401. This folder cannot, so wire it once next to
`configureApi`:

```ts
configureFiles({ onUnauthorized: () => emitAuthExpired() });   // whatever the API client's 401 path calls
```

It is called once per 401 download, and the error is thrown to the caller as well.

**Default headers.** Plan section 5.3 has the app send a User-Agent, `X-App-Version` and `X-Device-Id` on every
request. Set them once so downloads carry them too (and the portal's minimum-version gate applies):

```ts
configureFiles({ headers: () => ({ 'User-Agent': userAgent, 'X-App-Version': appVersion, 'X-Device-Id': deviceId }) });
```

## Pick a photo

```ts
import { isDenied, isPicked, pickImage } from '@/lib/files';

const result = await pickImage({ source: 'camera', maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024,
                                 tooLargeMessage: 'That picture is too large. Choose a smaller one.' });
if (isDenied(result)) { /* result.permission, result.canAskAgain: offer "Open Settings" when false */ }
else if (isPicked(result)) { /* result: {uri, name, type: 'image/jpeg', width, height, size} */ }
else { /* {canceled: true}: the person closed the picker; do nothing */ }
```

- Defaults: longest edge 1600 px, JPEG quality 0.8. A smaller picture is re-encoded but never enlarged. The output
  is always JPEG (HEIC and PNG become JPEG). If the picker reported no size, the result is looked at once more
  and shrunk if it is still too large.
- `source: 'camera'` asks for the camera permission first. A refusal is `{denied: true, permission: 'camera',
  canAskAgain}`, not an exception. The library needs no permission (iOS system photo picker, Android Photo
  Picker); if the system still reports one, you get `{denied: true, permission: 'library'}`.
- `maxBytes` is checked after shrinking. A larger file is deleted and the call rejects with `file_too_large`
  (`error.isTooLarge()`), with `tooLargeMessage` or `That picture is too large (3.4 MB). The limit is 2.0 MB.
  Choose a smaller one.`
- Other failures reject with `picker_failed` and a plain sentence.
- The manipulator's native context and image (each holds a decoded bitmap, about 48 MB for a 12 MP photo) are
  released as soon as the file is saved or the work fails, so several photos in a row do not pile up native memory.
- The camera app can be killed by Android while it is open; the lost result is not recovered.

## Pick a document

```ts
import { DOCUMENT_TYPES, pickDocument } from '@/lib/files';

const result = await pickDocument({ types: DOCUMENT_TYPES.spreadsheet, maxBytes: 20 * 1024 * 1024 });
// {uri, name, type, size}  |  {canceled: true}
```

`DOCUMENT_TYPES` has `pdf`, `csv`, `spreadsheet`, `image` and `any` (Android reports a CSV under several names, so
the list covers them). The file is copied into the cache folder. `type` comes from the system, or from the
extension when the system says `application/octet-stream`.

## Upload

```ts
import { appendFile, toFormFile } from '@/lib/files';

const form = new FormData();
appendFile(form, 'photo', picked);               // form.append('photo', toFormFile(picked))
form.append('inspection_id', String(id));
await api.upload('/inspections/photos', form, { idempotencyKey });
```

`toFormFile(source)` returns `{uri, name, type}`, the object React Native's FormData reads from disk. It accepts a
picked file or a raw asset from `expo-image-picker` / `expo-document-picker`, turns a bare path into `file://...`,
cleans the name, and throws `invalid_file` for a URI that is not a local file (a web URL, an empty string).

Do not queue a photo upload in the outbox unless the file is kept somewhere that survives: picked files live in the
cache folder, which the system may clear.

## What stays on the phone, and the wipe

- Downloads exist only in `<cache>/downloads/`, for the length of one share. Leftovers of an earlier run (a crash,
  an Android file that was waiting for its delayed delete) are deleted before the next download.
- Picked copies (the shrunk photo, the copied document) are in the cache folder too, in the folders the Expo
  pickers write to: `<cache>/ImagePicker`, `<cache>/ImageManipulator`, `<cache>/DocumentPicker`. Delete one after
  its upload with `discardPicked(uri)`.
- `clearDownloads()` is the sign-out wipe. It deletes the downloads folder and those three picker folders whole (so
  copies left by an earlier run of the app go too, not only the ones this run remembers), cancels the delayed
  deletes, and cancels a download that is still running: it discards its file instead of opening the share sheet
  for the next person. A running download keeps its file name reserved until its own clean-up has run, so the next
  person's download of the same name is numbered and never shares a file the old transfer may still write to.
  Synchronous, never throws. Register it once in the shell:

```ts
import { registerWipeHook } from '@/lib/storage';
import { registerDownloadsWipe } from '@/lib/files';

registerDownloadsWipe(registerWipeHook);   // runs on sign-out, "End shift" and every wipe
```

Optionally call `pruneDownloads()` at app start to remove leftovers early.

## Tests

Every function takes its native modules as an argument (`fs`, `sharing`, `imagePicker`, `manipulator`,
`documentPicker`) and defaults to the real ones. `testing/memoryFs.ts` is an in-memory `FilesFs`: files are text in
a Map, and `answers` scripts what each download returns (status, body, headers, or a failure). A module's own test
can also mock the whole folder with `jest.mock('@/lib/files')`.

## Why the download uses `expo-file-system/legacy`

The current `File.downloadFileAsync` throws on a non-2xx answer and drops the body, so the server's error envelope
is lost. The legacy `createDownloadResumable` resolves with the status, writes the body to the file whatever the
status is, reports progress and can be cancelled. The session type is `FOREGROUND`: on iOS the default background
session keeps retrying a dead connection for ever. The folder, listing and delete calls use the current
`File`/`Directory`/`Paths` API. If a later Expo release removes the legacy module, only `nativeFs.download` in
`fs.ts` changes.
