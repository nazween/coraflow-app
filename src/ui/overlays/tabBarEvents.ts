import { useEffect, type RefObject } from 'react';

import { useTheme } from '@/ui/theme';

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

/**
 * Tells the screen behind a tab to scroll to its top. The tab bar sends it when the person taps the tab they are
 * already on, as iOS does. `tab` is the tab's route name ("home", "feed", ...).
 */
export function emitScrollToTop(tab: string): void {
  const set = listeners.get(tab);
  if (!set) return;
  for (const listener of [...set]) listener();
}

/** Listens for "scroll to top" on one tab. Returns the function that stops listening. */
export function onScrollToTop(tab: string, listener: Listener): () => void {
  let set = listeners.get(tab);
  if (!set) {
    set = new Set();
    listeners.set(tab, set);
  }
  set.add(listener);
  return () => {
    const current = listeners.get(tab);
    current?.delete(listener);
    if (current && current.size === 0) listeners.delete(tab);
  };
}

/** The scrolling views this hook knows how to send to the top: ScrollView, FlatList and FlashList. */
interface Scrollable {
  scrollTo?: (options: { x?: number; y?: number; animated?: boolean }) => void;
  scrollToOffset?: (options: { offset: number; animated?: boolean }) => void;
  scrollToTop?: () => void;
}

/**
 * Makes a scrolling view go to its top when its tab is tapped again.
 *
 *   const list = useRef<FlashListRef<Row>>(null);
 *   useScrollToTopOnTabPress('feed', list);
 *
 * It scrolls with an animation, and without one under Reduce Motion. A tab whose screen is not mounted ignores it.
 */
export function useScrollToTopOnTabPress(tab: string, ref: RefObject<Scrollable | null>): void {
  const { reduceMotion } = useTheme();
  useEffect(
    () =>
      onScrollToTop(tab, () => {
        const view = ref.current;
        if (!view) return;
        const animated = !reduceMotion;
        if (view.scrollToOffset) view.scrollToOffset({ offset: 0, animated });
        else if (view.scrollTo) view.scrollTo({ x: 0, y: 0, animated });
        else view.scrollToTop?.();
      }),
    [tab, ref, reduceMotion],
  );
}
