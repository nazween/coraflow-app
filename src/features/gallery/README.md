# Dev gallery

Every component of `src/ui`, opened from a list, in light and dark. Development builds only.

- **Route:** `/dev/gallery` (`src/app/dev/gallery.tsx`, a thin file). In a release build (`__DEV__` false) it redirects
  to `/`. The gallery is `require`d inside an `if (__DEV__) { ... }` block, which Metro folds away in a release build,
  so `GalleryScreen` is left out of a release bundle. The story files are not all left out: most folders' indexes
  export their `stories` (as `layoutStories` and so on), and `@/ui` passes those on, so any screen that imports from
  `@/ui` still brings them in (Metro does not drop unused exports). Only the primitives' stories stay out of `@/ui`.
  Nothing links to it: type the path in the dev client, or open it with `router.push('/dev/gallery')`.
- **What it lists:** the `stories` array of each folder, imported by file: `primitives`, `layout`, `display`, `controls`,
  `overlays`, `feedback`, `signature` (`GALLERY_GROUPS`). A story is `{ id, title, render }` (`Story` from
  `src/ui/primitives/stories.tsx`); its id starts with its folder's name. To add a component to the gallery, add its story
  to its folder's `stories.tsx`; a new folder needs one line in `GALLERY_GROUPS`.
- **Light and dark:** the "Appearance" control (System, Light, Dark) at the top of the list and of every story switches
  the `ThemeProvider`'s scheme. `GalleryScreen` takes `appearance` and `storyId` props to start in a state, and `onClose`
  to show a Close button (the route wires it to the router).
- **Hosts:** the overlay stories open real sheets, action sheets and toasts, so the gallery mounts a `GestureHandlerRootView`
  and, unless the app shell has already mounted them, a `SheetHost` and a `ToastHost`. Two hosts would draw every sheet
  twice, so it looks at the hosts' count when it opens (the app shell mounts them first).
- **Android back** closes the open story and returns to the list.

`__tests__/GalleryScreen.test.tsx` opens every story in light and dark and fails on any console warning or error;
`__tests__/route.test.tsx` checks the dev and release behaviour of the route.
