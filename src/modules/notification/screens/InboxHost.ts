import { createContext } from 'react';
import type { View } from 'react-native';

/**
 * What the Inbox screen offers to the section components it renders. Every section is a component with no props
 * (`manifest.inbox.component`), so anything a section needs from the screen it sits in comes through this context. The
 * default does nothing, so a section can be rendered on its own, in a test or in a gallery.
 */
export interface InboxHost {
  /** The notification a push pointed at (`/(tabs)/inbox?highlight=<id>`), or null. */
  highlightId: number | null;
  /** Scrolls the screen so that this element is in view under the bar. Never throws. */
  revealElement: (element: View | null) => void;
  /** Calls `listener` when the end of the content comes near (the next page is wanted). Answers the function that stops it. */
  onNearEnd: (listener: () => void) => () => void;
}

const nothing = () => undefined;

export const NO_HOST: InboxHost = {
  highlightId: null,
  revealElement: nothing,
  onNearEnd: () => nothing,
};

export const InboxHostContext = createContext<InboxHost>(NO_HOST);
