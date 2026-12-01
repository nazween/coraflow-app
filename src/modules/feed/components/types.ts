import type { ReactNode } from 'react';

import type { FeedItem } from '../types';

/**
 * What every card offers to the tasks that come after this one (A-APP-21 fills them): a menu, the list of people who gave a
 * heart, and room under the text for a Translate link. All three are optional; a card works without them.
 */
export interface CardExtras {
  /** Shows a "more" button in the card's header that calls this (edit and delete live behind it). */
  onMenu?: (item: FeedItem) => void;
  /** Makes the heart count a button that calls this (who gave a heart). */
  onShowReactors?: (item: FeedItem) => void;
  /** Drawn under the text of the card. */
  renderBelowText?: (item: FeedItem) => ReactNode;
}

/** What the card needs from its screen. */
export interface CardCommon extends CardExtras {
  item: FeedItem;
  /** A tap on the heart: the wanted state is the opposite of what the card shows. */
  onToggleHeart: (item: FeedItem) => void;
  /** Show the whole text instead of six lines with "See more" (the post screen). */
  fullText?: boolean;
  testID?: string;
}
