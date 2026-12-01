# Feed module

The Feed tab (task A-APP-20; parity rows FEED-01, FEED-02, FEED-06, FEED-09). The same unified feed as the website: staff
posts, announcements, jobs, TripAdvisor mentions, trip and event cards, today's activities, guest reviews (TripAdvisor, Google,
Booking.com, Agoda, HolidayCheck) and Instagram posts, newest first with pinned posts on top. Writing, editing and deleting
posts, the list of people who gave a heart and Translate are task A-APP-21.

Two tabs (Y-APP-03, owner feedback on build 210: "on the feed have staff posts on the first default view, and reviews on the other
tab instead"): **Staff** is the one the app opens on and holds everything colleagues create; **Reviews** holds the guest reviews and
the resort's Instagram posts. See "Staff and Reviews" below.

It has a tab and no launcher tile: `menuCap` is `feed.menu`, a key the server never grants.

```
module.ts            manifest: tab slot "feed", onNotice, outbox kind "reaction"
keys.ts              ['feed','list'] · ['feed','detail',id] · ['feed','instagram'] · ['feed','reactions']
types.ts             FeedItem and friends: the server's own field names (published_at, is_pinned, link.route, can.edit), and `details`
schemas.ts           zod: every field read on its own, quiet defaults, an entry with no key is dropped
items.ts             pure helpers: cardKindOf, feedTabOf (+ FEED_TABS, DEFAULT_FEED_TAB, feedTabSpokenLabel, isStaffItem), sourceLabel,
                     ratingText, YouTube addresses, reactionKeysOf
cardText.ts          pure words and numbers of the designed cards: the leaderboard, dates and times, seats, the going stack
api.ts               getFeed(cursor) · getPost(id) · getInstagram() · getReactions(keys) · setReaction(key, reacted)
pending.ts           hearts given or taken back that the server has not confirmed yet, laid over every read
reactions.ts         toggleReaction / requestReaction, the outbox handler, the cache patches
navigation.ts        linkRouteOf (a card's link row), leavePost
hooks/useFeed.ts     useFeed (infinite list, refresh), useInstagram, usePost
hooks/useReactionSync.ts   the heart-count query: notice, focus, foreground and a 60 s timer
screens/FeedScreen.tsx     the tab: the Staff / Reviews control (FeedTabs) and one list for both
screens/PostDetailScreen.tsx   /m/feed/post/[id]
components/          FeedCard (picks the card) · PostCard · ReviewCard · LinkCard · MentionsCard · PlanCard · PersonDot ·
                     mentionsTheme (the emerald and the medals) · InstagramStrip · HeartButton · MediaPager ·
                     FeedImage (a picture with a placeholder) · ExpandableText · CardHeader · FeedSkeleton · Glyphs
testing/fixtures.ts  made-up entries and the fake server's /feed routes (tests only)
../../app/m/feed/    _layout.tsx (Stack, no native header) and post/[id].tsx (thin)
```

## The cards

`cardKindOf(item)` picks the card from `type` (and `source`):

| Entry | Card |
|---|---|
| `ta_mentions` with `details.leaderboard` | `MentionsCard` (see "Designed cards" below) |
| `post`, `announcement`, `job`, `ta_mentions` (no details) | `PostCard`: avatar, name, relative time, a Pinned pill, a type pill for announcement, job and mention, text (six lines, then "See more"), the photos or a YouTube thumbnail, the heart. A pinned post and an announcement have an accent edge and a tinted header band |
| `review` (any platform) | `ReviewCard`: platform pill (icon and name), star and "5 of 5", title, text, "By <name>" |
| `trip`, `event`, `activity` with `details` | `PlanCard` (see "Designed cards" below) |
| `trip`, `event`, `activity` (no details) | `LinkCard`: what it is, title, text, "4 of 10 going", and a "See the trip" row that opens `item.link.route` when that module is installed and the route is one the app opens inside that module |
| `instagram_post` | `PostCard`: the picture and the caption; "View on Instagram" when the strip knows the permalink (the entry carries none) |
| any other type | `PostCard` as plain text: its words and its heart |

Photos sit in a fixed 4 by 3 box (a YouTube thumbnail in 16 by 9), so a card has its height before the picture loads. Several
photos page sideways with page dots; a screen reader hears one adjustable "Photos" control ("Photo 2 of 4"). A YouTube entry
opens `https://www.youtube.com/watch?v=<id>` with `Linking`; the id must be exactly 11 of `[A-Za-z0-9_-]`, nothing else is ever
turned into an address. Picture addresses that are not http(s) are dropped by the schema.

## Pictures that cannot load (X-APP-03)

Every picture of the feed (the Instagram tiles, the photos of a card, a YouTube thumbnail) goes through `components/FeedImage.tsx`.
A picture with no address, or whose load fails (`onError`), is replaced by a placeholder of the same width and height, so the
layout does not jump: a tile in the theme's `fill` colour with the mark in the middle in `muted` (the Instagram mark, drawn
in `Glyphs.tsx`, for an Instagram tile or an Instagram card; the kit's `camera` for every other picture). It is decoration: hidden
from a screen reader, so a tile keeps its own label ("Instagram post: ...") and a card keeps its text.

- Why it matters: Instagram's picture links carry a signature that expires, and an expired link answers 403. Every link the portal
  held went stale in September 2026 because the scraper's scheduled task stopped; the data fix is on the server, outside the app.
  The app now degrades cleanly for that and for any later expiry, a deleted file or a phone with no signal.
- The failed address is remembered (not "has failed"), so a card that is recycled for another entry, or a fresh link from the
  server, is tried again. The addresses are kept for the life of the app in `FeedImage.tsx` (at most 500, oldest forgotten
  first), so a picture drawn again (the strip after a switch to Staff and back, a card that scrolls back in) shows the
  placeholder at once instead of asking for a dead link again. A failure while the phone is offline is not kept for later:
  that picture is tried again the next time it is drawn. Tests call `resetFailedImagesForTests()` in `beforeEach`.
- The Instagram strip: a tile with no address or a failed one shows the placeholder and still opens its permalink. When no
  tile has a picture left that may load, the whole strip is hidden, heading included, so there is never a title over empty tiles.
  Fresh links bring it back.
- An `instagram_post` card keeps its caption, "View on Instagram" and its place in the list; the 4 by 3 picture box shows the
  placeholder. An Instagram card with no picture address has no picture area at all (`schemas.ts` turns it into no media), so
  there is no empty box either. A YouTube thumbnail that fails shows a plain tile (fallback `plain`, no mark) under the play
  mark and still opens the video.
- The Home tab's feed highlight (`src/modules/home/components/FeedHighlight.tsx`) draws its post photo with `FeedImage` too, so it has the same
  placeholder, and its review with the same platform pill and star as `ReviewCard` (X-APP-06).

FlashList hands a card to another entry when it recycles it, so the open state of "See more" and the page of a photo pager live in
`useRecyclingState`, keyed by the entry's key.

## Designed cards (X-APP-06)

Owner feedback on TestFlight build 209: the guest-mentions post was a long plain list and the trips looked like text. The cards below are
drawn from `item.details` (task X-BE-02: the structured part the website's cards read from `item.meta`). `schemas.ts` keeps `details` only
when it fits the entry's type, so `FeedCard` chooses by what is there: **no details, the card the entry always had** (`PostCard`, `LinkCard`).
Colours come from theme tokens, except the mentions emerald and the medals, which are a light/dark pair in `components/mentionsTheme.ts` (the
theme folder belongs to another task; the shape is the same as a token, so they can move there). `mentionsTheme.test.ts` holds every pair to
4.5:1 (text) or 3:1 (the bar) in both schemes.

**Guest mentions (`MentionsCard`).** An emerald gradient header (the website's, a little deeper so that white text holds 4.5:1): a "Guest
mentions" chip with a trophy, the title "Top-rated Freedom Fighters", the period ("21 Oct – 20 Nov 2026", the website's hyphen set as an en dash)
and the totals. Then one row per person, in the order the server sent: the place (a gold, silver or bronze disc for 1 to 3, a plain number after;
the number is always there), the photo or initials (`PersonDot`, 36 pt), the name with a department chip, the count in an emerald chip, and a bar.
The bar is as long as the count is against the leader's count (`barFraction`), in emerald that fades from full strength to 40 per cent down the
list (`barOpacity`, worked out against the whole list, so a row does not change when the rest open). The top 10 show first; "Show all N" opens
the rest (they fade in; under Reduce Motion nothing animates) and "Show top 10" shuts them. The card has no text of its own, as on the website;
the heart and the card menu stay. A screen reader hears the header as one sentence and each row as one ("Rank 1, <name>, <department>, 11
mentions"); the toggle is an expandable button.

**Trip, event, activity (`PlanCard`).** From the top: a date tile (the month on a coloured band, the day below; a trip is sky, an event is coral,
an activity is teal, each with the ink the theme documents for that fill; the kind's icon when the entry has no date the app can read), a kind pill,
the title and the time ago; the words of the post (an event and an activity only, see below); the facts with an icon each (when, where, who it is
for); the seats as "12 of 20 places" with a slim bar and the places left ("3 going" and no bar when there is no limit); the faces of the people going
(five, then "+N"; `PersonDot`, 28 pt); the heart and the state of joining, in a row drawn only when one of them is there; and the "See the trip"
row. The state is **Joined** (a tick), **Full** (an icon and the word) or **Open to join**, a coral-to-pink button with an arrow, black ink and a
light haptic. Its words say what it does: it opens the trip or event, where the one real Join button is (joining, and that module's outbox and
cache, stay its own). A card whose module is not installed has no Open to join button and no link row.

A trip with a departure (`starts_at` or `starts_label`) shows no words of its own and no `renderBelowText`: the portal writes a trip's words as
"New Trip: ...", "Departure: ...", "Return: ..." lines, the same facts as the card's in plain text, and the website hides them on the same rule
(`feed.blade.php`: a trip with `meta.departure_date`). A trip with no departure keeps its words, as do events and activities, whose words are the
organiser's own; `LinkCard` (no `details`) keeps them all, as before. The data has no
vessel, transport or category (the website's meta does not either), so the kind pill stands in for it, and "For <department>" shows when a trip is
for one department.

**Announcements and pinned posts (`PostCard`).** A 4 pt accent edge down the card and a tinted header band: coral for a pinned post (it wins), sky
for an announcement, with the Pinned and Announcement pills on capsules of the card colour. The words of the pills carry the meaning; the edge and
the tint are hidden from a screen reader. Photos and their placeholders are untouched.

Small touches: the heart and every button use `PressableScale` (press feedback, a fade under Reduce Motion); the bars sweep in from the left (not
under Reduce Motion); Open to join plays a light haptic and "Show all" a selection haptic. Every target is 44 pt or more, no text row has a fixed height or
a line limit, and text scales to the kit's cap (1.6 for running text, 1.3 for numerals).

`FeedCard` keeps its props, and the cards take the same `CardExtras` (`onMenu`, `onShowReactors`, `renderBelowText`). `MentionsCard` shows no text,
so it never calls `renderBelowText`; `PlanCard` does, under the post's words, for an event, an activity or a trip with no departure. `onMenu` is used by `PostCard` and `MentionsCard` (a trip or an event
cannot be deleted from the feed).

## Staff and Reviews (Y-APP-03)

The control at the top of the list has two segments, **Staff** (first, chosen when the app starts) and **Reviews**. It replaced the
All / Staff filter of build 210. Every entry is on exactly one tab, decided by the pure `feedTabOf(item)` in `items.ts`:

| Tab | What is on it |
|---|---|
| Staff | `post`, `announcement`, `job`, the TripAdvisor mentions card (`ta_mentions`, though its source says TripAdvisor), `trip`, `event`, `activity`, and any type the app does not know (so a new kind of post is never hidden on a tab nobody opens) |
| Reviews | `review` (every platform, including one the server adds later) and `instagram_post` |

It goes by the entry's `type` (through `cardKindOf`), never by the source, so a source the server adds changes nothing. The split is done
on the phone, like the old filter: the server's pages mix both tabs, so a filter there would break them.

- **Remembered for the session, not across starts.** The chosen tab is the Feed screen's own state. The Feed tab of the app stays mounted
  while the app runs, so leaving it and coming back, a refresh and a notice keep the choice. Nothing is written to storage, so every start of
  the app opens on Staff. (A shared phone that signs one person out and another in keeps the choice only if the tab screen stays mounted; the choice is a view setting, not personal data.)
- **Each tab keeps its own scroll position.** There is one list for both tabs (two lists would load and draw every card twice). The place
  is kept as a card, not as pixels: leaving a tab writes down the key of the card at the top of the screen and how far the list was past
  that card's top, taken from the Screen's own scroll record (`useScreenScroll().scrollY`), or "the top" when the Staff / Reviews control
  is still in view. Arriving finds that card again by key in the tab's cards and calls `scrollToIndex({ index, viewOffset })`, which waits
  for the cards around it to be measured, adds this tab's header height and stops at the end of the list. A card that is no longer there,
  and a tab never visited, go to the top. The list's own `getAbsoluteLastScrollOffset()` is not used: it is wrong after a switch with no
  scroll (the Reviews header, with the Instagram strip, is taller), and a pixel offset lands on another card in a list whose heights by index
  belong to the other tab, or after new entries arrived on top. A read that drops the pages after the first (focus, foreground, and pull to
  refresh) puts both places back to the top. Not seen on a phone yet.
- **An empty tab says so:** "No staff posts yet" / "No reviews yet" (`feed-empty-staff`, `feed-empty-reviews`). When a tab has nothing on the pages
  loaded and more pages exist, the screen reads on by itself, one page at a time, for either tab, but at most `FEED_SEARCH_PAGES` (5) pages in a
  row: the server builds the whole feed for every page, so a tab with no entries, or only old ones, must not read the feed to its end. It then
  says none is in the latest part of the feed, with a "Look further back" button that reads the next batch of five (`feed-staff-searched`,
  `feed-reviews-searched`). The list's end does not carry the search on by itself while the tab is empty. A
  page that fails shows "Couldn't load more posts" / "Couldn't load more reviews" with "Try again" (`feed-staff-error`, `feed-reviews-error`);
  offline it says nothing for this tab is saved on the phone and more will load when connected (`feed-staff-offline`, `feed-reviews-offline`).
- **Pull to refresh, paging, notices and the heart counts** work as before. The heart-count read asks for every loaded entry that shows a
  heart, on both tabs, so a count is right when the person switches.
- **The "New post" button is on Staff only** (a post made there is on Staff). A `headerRight` given to `FeedScreen` replaces it and shows on
  both tabs.
- **The Instagram strip is on Reviews**, above the cards, as it was on All. Staff has none.
- **A screen reader hears "Staff, tab, 1 of 2, selected"** and "Reviews, tab, 2 of 2". The kit's `Segmented` is a radio group ("radio button,
  checked"), so `FeedScreen.tsx` has its own `FeedTabs`, drawn like `Segmented` (the same track, the same thumb that slides, a selection
  haptic; the thumb slides in 300 ms on the soft spring and, under Reduce Motion, fades in at the new segment instead) but with the words of a tab. Each segment's label is `feedTabSpokenLabel(tab)` ("Staff, tab, 1 of 2") and its state is `selected`;
  it has `accessibilityRole="none"` on purpose, because a `tab` role would make the phone say "tab" a second time and neither platform says the
  position by itself. If the kit's `Segmented` ever gets a tab mode, `FeedTabs` can go. The test ids are `feed-tabs`, `feed-tab-staff` and `feed-tab-reviews`.

## The list

- `GET /feed?cursor&limit=10`, infinite, `next_cursor` from `meta`. Pull to refresh trims the cache to the first page and reads it
  again (the server builds the whole feed for every page, so refreshing five pages would cost five merges). Offline, a pull shows
  "Needs a connection" and starts nothing.
- The reads the list starts by itself trim the same way: the Feed tab gaining focus, the first mount after a restore and the app
  returning to the foreground on the Feed tab read the first page alone, and only when the list is stale (30 s, or marked stale by
  a notice); the list then goes back to the top. TanStack's own refetch on mount and on window focus are off. While the tab is not
  focused the list query is not subscribed (`subscribed: focused`), so a notice only marks it stale. A notice while the tab is
  focused refetches the loaded pages, so the person keeps their place (and reconnecting does the same).
- Staff / Reviews is done on the phone (see "Staff and Reviews"). When the tab leaves nothing on the pages loaded and more pages exist,
  the screen reads on by itself, one page at a time, driven by the query's state: it asks again whenever a read of the list has ended,
  so a refetch that was running when the tab was picked does not stall it. The skeleton shows only while a page read is really running.
  A feed with no entry for a tab at all (no reviews anywhere) is read to its end, a page at a time, the first time that tab is opened.
- The Instagram strip (`GET /feed/instagram`) sits under the control on Reviews and is hidden on Staff, when empty and when it fails.
- The list is persisted with the rest of the module's cache (24 h, never on a shared phone, cleared on sign-out). Offline the cached
  cards stay; the tab bar carries the global banner. The post screen is pushed, so it draws its own `OfflineBanner`.

## Hearts

A heart is `PUT /feed/items/{key}/reaction {reacted}`: the wanted state, never a toggle, so a retry and a lost answer are safe.
It goes through the outbox (kind `reaction`).

1. The tap changes the heart and the count at once in every cached copy (list pages and post), keeping each query's age.
2. `pending.ts` remembers the wanted state per item, and every read (list, post, heart counts) is laid over by it, so a read
   that was already on its way, or that comes while the phone is offline, cannot paint the old numbers back.
3. A newer tap for the same item cancels an older entry that has not been tried (`outbox.cancel`) and queues the newest. The state a
   tap starts from is read from the cache, not from the card, so two quick taps are right.
4. On success the server's `{count, reacted}` is written into the cache. On a refusal (422, 403, 404, a conflict) the numbers go
   back to what they were before the first unsent tap, the server's sentence is shown in a toast, and the counts are asked again.
5. Signing out and "End shift" clear the pending notes (a wipe hook).
6. The outbox handler writes into the query client that the Feed tab and the post screen bind when they mount
   (`bindReactionClient`), so a heart queued before a restart is still applied once a Feed screen is shown. Before that, the
   heart-count read on the tab's first focus brings the server's numbers.

`reactions.enabled` false hides the heart and the count (the admin's settings, and cards that cannot be hearted such as Instagram).

## Heart counts and notices

The server sends at most one reaction notice per item per 10 seconds and drops the change that follows, so the app does not rely
on the notice. One query, `['feed','reactions']`, asks `GET /feed/reactions?keys[]=` for the keys that are loaded (the first 50
that show a heart) and writes the answer into the cached list and post. It runs

- when a reaction notice returns that key from `onNotice` (and only that key: the list is **not** refetched),
- when the Feed tab gains focus (the query is enabled again and is never fresh),
- when the app returns to the foreground while the tab is focused (TanStack's focus manager),
- every 60 seconds while the tab is focused and the app is in the foreground.

While the tab is not focused the query is disabled: no request, and a notice that arrives then does nothing. A post notice makes
`['feed','list']`, `['feed','detail',id]` and `['home','summary']` stale. Other modules make the list stale by naming
`['feed','list']` from their own `onNotice` (trips, events, activities, TripAdvisor mentions, feed settings: wave A plan 2.5).

## For task A-APP-21

`FeedScreen` takes `headerRight` (the "New post" button). The cards take `onMenu(item)`, `onShowReactors(item)` and
`renderBelowText(item)` (`components/types.ts`, `CardExtras`); `FeedScreen.tsx` and `PostDetailScreen.tsx` each have a
`CARD_EXTRAS` constant, empty here, which is where they are filled. The outbox handlers of `post_update` and `post_delete` go next
to `reaction` in `module.ts`. `patchCachedItems(client, change)` in `reactions.ts` walks every cached list page and post and is
the helper for patching or removing an entry.

## Icons the set does not have

`star` (the rating), `play` (the YouTube mark) and `instagram` are drawn locally with react-native-svg (`components/Glyphs.tsx`).
The Instagram mark is used in the placeholder of a picture that cannot load; the card's own header still wears the kit's camera
circle. A "more" glyph (three dots) is drawn there too for the card menu. Report for F-APP-02: `star`, `play`, `more`, `instagram`,
and a photo glyph (the placeholder uses `camera` until the set has one).

## Tests

`npx jest src/modules/feed --maxWorkers=2` (`cardText`, `mentionsTheme`, `mentionsCard`, `planCard`, `emphasis` and
`designedFeed` are the X-APP-06 ones; `items.test.ts` has `feedTabOf` for every type and source, and `FeedScreen.test.tsx` the tabs:
opens on Staff, the spoken labels, only that tab's cards, no extra request, the New post button, the scroll places, the empty and the
searching states). A test of a guest review or an Instagram card opens the Reviews tab first (`feed-tab-reviews`). They use the harness (`createFakeServer`, `renderWithApp`) and
`testing/fixtures.ts`, which keeps the hearts like the real server and pages by cursor. Timer tests use fake timers with
`advanceTimers: true`.
