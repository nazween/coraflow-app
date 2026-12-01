/**
 * Tells which control got screen reader focus back after the full-screen photo viewer closed. Tests only.
 *
 * A test renderer has no native views, so findNodeHandle finds nothing: this hands out a handle per view and remembers the view, so
 * the test can read the testID of the one that got focus. The preset's own mock is already loaded, so the function is replaced on it.
 */
import { AccessibilityInfo } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/**
 * Opens the viewer (the tile press), closes it, and answers the testID of the control screen reader focus went back to. It is
 * closed with its Close button (`close` is the button's test id), or by whatever the step given does (a change that takes the
 * photo away while the viewer is open).
 */
export async function focusAfterClosing(
  open: () => Promise<unknown>,
  viewerId: string,
  close: string | (() => Promise<void> | void),
): Promise<string | undefined> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');
  const views: unknown[] = [];
  const handles = jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
    if (!node) return null;
    views.push(node);
    return views.length;
  });
  const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
  try {
    await open();
    await screen.findByTestId(viewerId);
    // Focus moves into the viewer as it opens; only the return to the opener is watched here.
    await waitFor(() => expect(focus).toHaveBeenCalled());
    focus.mockClear();

    if (typeof close === 'string') await fireEvent.press(screen.getByTestId(close));
    else await close();
    await waitFor(() => expect(screen.queryByTestId(viewerId)).toBeNull());
    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
    const view = views[(focus.mock.calls[0][0] as number) - 1] as { props?: { testID?: string } } | undefined;
    return view?.props?.testID;
  } finally {
    handles.mockRestore();
    focus.mockRestore();
  }
}
