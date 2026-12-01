# UI feedback and states

What a screen shows while it loads, when there is nothing to show, when a load failed, when the phone is offline and when the
person may not open something. Plain props only: nothing here imports `src/lib` (an `ApiError` is accepted by shape).
Toasts, sheets and the tab bar are in `../overlays`.

| Export | What it is |
|---|---|
| `Banner` | An inline message: `tone` `warn`, `danger` or `ok`, an icon chip, a title, an optional small line, an optional action or `onPress`, `busy` for a spinner. |
| `OfflineBanner` | The one global connection banner. `status` is `online`, `offline`, `syncing` or `synced`; `pendingCount` is the outbox count; `onRetry` makes it a button. |
| `Skeleton`, `SkeletonRow` | Grey placeholders with a 1.2 s sweep. `SkeletonRow` has the footprint of a list row (`count`, `leading`, `lines`, `card`) and reads as one "Loading". |
| `EmptyState` | A card with a round icon, a title, a sentence and an optional button. |
| `ErrorState`, `errorSentence()` | "Couldn't load this" with one sentence for an `ApiError`-shaped `{code, message, status}` and a "Try again" button. |
| `ForbiddenState` | "You don't have access", with no "Try again". |
| `ProgressBar` | A teal fill on a grey track; `value` 0 to 1. |
| `Spinner` | Re-exported from `@/ui/primitives`. |

Import by file path or from `index.ts`. The gallery entries are in `stories.tsx` (`stories`, and `feedbackStories` from the
index).

## Rules these files keep

- **Status is never colour alone.** A banner has an icon and words; the tone only tints it. Banner text is `lagoon` and
  `muted` on `sand`, `dangerTint` and `tealTint`, the pairs `pairs.ts` holds at 4.5:1 in both schemes. The icon ink
  (`coralInk`, `danger`, `tealInk`) sits on a card-coloured chip.
- **Announced when they appear.** Banners and the error card are live regions (assertive for `danger`); a banner or card with
  no button reads as one sentence, and with a button the words and the button stay separate stops.
- **Skeletons match the real thing.** `SkeletonRow` is 58 pt high with the row's padding, so nothing jumps when the content
  arrives. The individual bars are hidden from screen readers; the group says "Loading" and is marked busy. Under Reduce
  Motion the sweep is not drawn at all.
- **Rows grow.** No fixed heights on text: banners and cards use `minHeight` and let their text wrap.

## ErrorState and the sentence

```tsx
<ErrorState title="Couldn't load WiFi access" error={error} onRetry={refetch} retrying={isFetching} />
```

`errorSentence(error)` maps the codes of plan section 5.2 to words: `network` and `timeout` give the mockup's "Check your
connection and try again."; `forbidden`, `not_found`, `rate_limited`, `busy` and `maintenance`, `server_error`,
`upgrade_required` and the 401 codes each have their own sentence. For any other code (`conflict`, `validation_failed`,
`bad_request`) it uses the server's `message`, which the API writes "for the user", and with no message it chooses by
status. It never returns an empty string. `ForbiddenState` is for the 403 screen; it offers no retry because asking again
will not change the answer.

## OfflineBanner

The shell passes the connection and the outbox: `<OfflineBanner status={...} pendingCount={n} onRetry={...} />`. Offline with
changes waiting reads "Offline · 3 changes waiting" with "They will send when you're back online."; with nothing waiting
and a retry it reads "Tap to try again". Online with changes still waiting shows "Sending 2 changes" with a spinner; `synced`
is the teal "Back online" the shell shows briefly. It fades in over 340 ms and out over 200 ms, also under Reduce Motion (a
fade is not travel).

## Tests

Render and interaction tests for every component in both colour schemes, including the contrast of each tone's pairs, the
sentence for each error code, the shimmer's timing and its absence under Reduce Motion, and the gallery. Hidden elements (the
skeleton bars, icon chips) are found with `{ includeHiddenElements: true }`.
