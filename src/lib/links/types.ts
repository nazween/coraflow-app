/**
 * The data of a push, or of a row of the notification list: the keys the router reads. Everything arrives as text
 * from the server (FCM data values are strings) and is untrusted, so each field is `unknown` and read with care.
 * Other keys (task_id, exit_pass_id, click_action, ...) may be present and are ignored.
 */
export interface PushLinkData {
  /** An app route such as "/m/exit_pass/123". Sent once the server's push extras are switched on. */
  route?: unknown;
  /** A web path such as "/exitpass" or "/tasks". Always sent. */
  url?: unknown;
  /** The notification type. The server's route map turns it into `route`; the router does not read it. */
  type?: unknown;
  /** The id of the app_notifications row. Sent once the server's push extras are switched on. */
  notification_id?: unknown;
  [key: string]: unknown;
}

/** Anything that can be turned into a screen: push data, or the text of a link or a web path. */
export type LinkInput = string | PushLinkData;

/** What the router needs from the rest of the app (both come from the module registry in the shell). */
export interface LinkDeps {
  /** Maps a web path such as "/exitpass/42" to an app route such as "/m/exit_pass/42", or gives null. */
  resolveWebUrl: (url: string) => string | null | undefined;
  /** Whether the signed-in person holds a capability such as "exit_pass.access". Left out: nothing is checked. */
  can?: (capability: string) => boolean;
}

/**
 * What to do with a link:
 *  - `{route}`            navigate to this app route (always a validated "/m/..." or "/(tabs)/..." route)
 *  - `{fallback:'inbox'}` the link cannot be routed or is not allowed: show the inbox, and when the push had a
 *                         notification id, scroll that row into view
 *  - `{ignored:true}`     not a link for the router (empty, or the Google sign-in callback): do nothing
 */
export type LinkResult =
  | { route: string }
  | { fallback: 'inbox'; notificationId?: string }
  | { ignored: true };
