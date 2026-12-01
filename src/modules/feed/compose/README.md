# Feed actions (`src/modules/feed/compose`, task A-APP-21)

New post, edit, delete, who gave a heart, and Translate. The two Feed screens fill the cards' optional props through one hook,
`useFeedActions`; the manifest registers the two outbox handlers from `outbox.ts`.

| File | What it holds |
|---|---|
| `useFeedActions.tsx` | `useFeedActions({compose?, onDeleted?})` gives `extrasFor(item)` (the card's `onMenu`, `onShowReactors`, `renderBelowText`), `headerRight` (the "New post" glass button, only with `feed.post`) and `overlays` (every sheet, rendered once beside the list). Its functions keep their identity. |
| `ComposeSheet.tsx`, `PhotoPicker.tsx` | New post: a large sheet, text (5000, counter from 500 left), up to 10 photos or a YouTube link (not both: the server keeps the link and drops the photos), "Post". |
| `EditPostSheet.tsx`, `PostMenu.tsx` | The card menu (an action sheet from `item.can`) and the edit sheet. |
| `ReactorsSheet.tsx` | Who gave a heart: `GET /feed/items/{key}/reactors`, read at every opening, never persisted; past the 100 people the server lists it says how many more (`meta.total`). |
| `TranslateLink.tsx`, `translations.ts` | "Translate" under non-Latin text. The state lives in a store by item key (FlashList reuses views), capped at 150 items, wiped on sign-out. |
| `api.ts`, `schemas.ts` | The calls, the compose and edit rules, the YouTube test, the 422 field mapping and the readers of the reactors and translate answers. |
| `outbox.ts` | `requestPostEdit`, `requestPostDelete` (optimistic) and the handlers `postUpdateHandler` and `postDeleteHandler` (kinds `post_update`, `post_delete`). |
| `cache.ts`, `draft.ts` | Edits of the cached pages (insert, set text, remove and restore a row), and the in-memory draft with its Idempotency-Key. |
| `testing.ts` | Tests only: the write routes, reactors and translate on the fake server, `hold()` to see a loading state, `cachedFeedKeys`. |

## Rules that are easy to break

- **A new post is never queued.** Its photos are files in the cache folder, which may be gone when the phone is back online. It
  is sent straight away as multipart `POST /feed/posts`. One Idempotency-Key belongs to the draft and to the exact content (text,
  link, photo files): a retry after a lost answer reuses it, changed content gets a new one. Offline, "Post" says "Needs a
  connection" and the text and link stay as the draft. The photos are discarded when the sheet closes.
- **Edit and delete show their change first, then go through the outbox.** An unanswered edit or delete is remembered, and a
  small watcher on the query cache lays it over every list or post read that lands meanwhile, so an old read cannot paint the old
  text or the deleted card back. A refusal puts the text or the card back where it was and shows the server's own sentence; a
  404 on a delete leaves the card out.
- **The menu follows the server.** "Edit post" only with `can.edit`, "Delete post" only with `can.delete`; the server decides again.
- **Handlers write into the query client the screens bind** (`bindComposeClient`). After a restart with a write still queued, the
  cache is patched once a Feed screen has been shown; the toast on a refusal always shows.
- **Translate needs the connection** unless the phone already holds the translation (then showing it needs none).
- A toast raised while a sheet is open is drawn above the sheet but is outside the sheet's accessibility group, so tests find it
  with `{ hidden: true }`. The toast announces itself with `announceForAccessibility`.
