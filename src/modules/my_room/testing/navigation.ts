/**
 * A stand-in for the navigator around a screen, so a test can blur a screen and focus it again the way going to another screen
 * and coming back does. The operations kit's `useLiveQuery` reads this context. Tests only.
 */

type Listener = () => void;
type Event = 'focus' | 'blur';

export interface FakeNavigation {
  /** What `NavigationContext` is given. */
  value: unknown;
  /** The screen lost focus: another screen was pushed on top of it. */
  blur(): void;
  /** The screen is the focused one again: the screen on top of it was closed. */
  focus(): void;
}

export function fakeNavigation(): FakeNavigation {
  let focused = true;
  const listeners: Record<Event, Set<Listener>> = { focus: new Set(), blur: new Set() };
  const emit = (type: Event) => {
    for (const listener of [...listeners[type]]) listener();
  };

  return {
    value: {
      addListener(type: Event, listener: Listener) {
        listeners[type].add(listener);
        return () => {
          listeners[type].delete(listener);
        };
      },
      isFocused: () => focused,
    },
    blur() {
      focused = false;
      emit('blur');
    },
    focus() {
      focused = true;
      emit('focus');
    },
  };
}
