/**
 * The Home screen's data, as the screens use it (wave A plan 3.1, GET /home). `schemas.ts` parses the server's answer into
 * exactly these shapes: unknown card kinds and states, unknown icon names and malformed list rows are made safe there, so
 * a component never checks for them.
 */
import type { ReactNode } from 'react';

import type { IconName } from '@/ui/Icon';

/** The four layouts the server knows. A new one the app has never heard of is still carried as text. */
export type HomeProfile = 'admin' | 'hod' | 'employee' | 'security' | (string & Record<never, never>);

/** What a count card shows: `count`, `money`, `percent` and `rank` count up, `text` is shown as written. */
export type CardKind = 'count' | 'money' | 'percent' | 'rank' | 'text';

/** `error`: the card could not be computed (its number is missing); `loading` is for a card the app is refreshing. */
export type CardState = 'ok' | 'error' | 'loading';

/** `warn` asks for attention (a warm icon square); every other tone from the server reads as `default`. */
export type CardTone = 'default' | 'warn';

/** One count card of the cards grid (and of the proposed group). */
export interface HomeCard {
  id: string;
  label: string;
  kind: CardKind;
  /** The number (or the word) the card stands on; null for a card in state `error`. */
  value: number | string | null;
  /** The value as the server writes it: "268", "$412.50", "#3", "61%", "Semifinal". */
  display: string;
  caption: string;
  icon: IconName;
  /** The module that opens when the card is pressed. The card is hidden when no installed module has this id. */
  module: string;
  route: string | null;
  proposed: boolean;
  state: CardState;
  /** 0 to 1 for a card that draws a progress bar, else null. */
  progress: number | null;
  tone: CardTone;
}

/** One row of "Needs you": something that waits on the person. */
export interface NeedsYouRow {
  /** The counter's key, "exit_pass.pending"; it ties the row to the Inbox counts. */
  key: string;
  title: string;
  subtitle: string | null;
  count: number;
  icon: IconName;
  module: string;
  route: string;
}

/** A shortcut button under the cards (the two security shortcuts). */
export interface HomeShortcut {
  id: string;
  label: string;
  icon: IconName;
  module: string;
  route: string;
}

/** The little number or text on a quick-action tile. Only a `count` is drawn on the tile; the rest is spoken. */
export interface TileBadge {
  kind: string;
  display: string;
}

export interface QuickActionTileData {
  id: string;
  label: string;
  icon: IconName;
  module: string;
  route: string;
  badge: TileBadge | null;
}

export interface QuickActions {
  /** Every id of the person's order, as the server normalised it. The grid follows this list. */
  order: string[];
  /** False while previewing another layout: the saved order is the person's own. */
  editable: boolean;
  items: QuickActionTileData[];
}

export interface RoomMate {
  name: string;
  is_you: boolean;
  is_captain: boolean;
}

/** The "Room Captain of the Week" card: names only. */
export interface RoomCaptain {
  room_number: string;
  block: string | null;
  week: { from: string; to: string };
  mates: RoomMate[];
  module: string;
  route: string;
}

export interface PostHighlight {
  key: string;
  post_id: number;
  author: { name: string; avatar_url: string | null } | null;
  text: string;
  image_url: string | null;
  published_at: string | null;
  route: string;
}

export interface ReviewHighlight {
  key: string;
  source: string;
  rating: number;
  author: string;
  text: string;
  published_at: string | null;
}

export interface Highlights {
  post: PostHighlight | null;
  review: ReviewHighlight | null;
}

export interface Greeting {
  first_name: string;
  /** Today in Maldives, "2026-11-22". The sky draws its own date from the clock; this is the server's. */
  date: string;
  /** "Admin · Resort-wide", or the department. */
  line: string;
  /** Null when the server named an icon the app does not have. */
  line_icon: IconName | null;
}

/** The whole answer of GET /home. */
export interface HomeData {
  profile: HomeProfile;
  /** The layouts the person may preview ("Viewing as"); empty without `home.view_as`. */
  profile_options: HomeProfile[];
  previewing: boolean;
  /** When the server computed these numbers (ISO 8601). Null when it did not say. */
  as_of: string | null;
  greeting: Greeting;
  /** True when the person has a "Needs you" section at all (an Employee approves nothing). */
  can_approve: boolean;
  needs_you: NeedsYouRow[];
  cards: { title: string; items: HomeCard[] };
  proposed: { title: string; items: HomeCard[] };
  shortcuts: HomeShortcut[];
  quick_actions: QuickActions;
  room_captain: RoomCaptain | null;
  highlights: Highlights;
}

/** The sign-in methods the "Sign in faster" card can offer. */
export type SigninPromptMethod = 'pin' | 'passkey';

/** The answer of GET /inbox/counts, as Home reads it (the Inbox module owns the screen). */
export interface HomeInboxCounts {
  counts: Record<string, number>;
  badge: number;
  rows: { key: string; count: number }[];
}

/**
 * What the Admin Home task (A-APP-11) can hand to the Home screen. Every prop is optional and the screen works without
 * all of them.
 */
export interface HomeScreenProps {
  /**
   * The layout to ask the server for ("Viewing as"). Without it the server picks the person's own. It is part of the
   * query key: `['home', 'summary', profile]`.
   */
  profile?: string;
  /** Drawn right under the greeting, above "Needs you": the "Viewing as" control and the preview banner. */
  renderBelowGreeting?: (home: HomeData | undefined) => ReactNode;
  /**
   * Drawn under the cards grid: the proposed group. Gets the proposed cards whose module is installed and the server's
   * title; it is called only when there is at least one. Without it nothing shows.
   */
  renderProposed?: (items: HomeCard[], title: string) => ReactNode;
  /** Called when a card in state `error` is pressed. Without it the whole screen is refreshed instead. */
  onRetryCard?: (id: string) => void;
  /** Called by the "Edit" link of "Quick actions". Without it the link is not drawn. */
  onEditQuickActions?: () => void;
  /** Called when the WiFi tile is pressed instead of opening its route. */
  onOpenWifiTile?: () => void;
  /**
   * Turns on drag to reorder for the quick-action tiles. It gets every id of the person's order in its new order: the
   * dragged tiles first, then the ids that are not drawn on Home (past the eighth tile, or of a module that is not
   * installed), so nothing the server listed is lost.
   */
  onReorder?: (order: string[]) => void;
}
