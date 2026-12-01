/**
 * Tells which control got screen reader focus back after a sheet closed. Tests only.
 *
 * A test renderer has no native views, so findNodeHandle finds nothing: this hands out a handle per view and remembers the view, so
 * the test can read the testID of the one that got focus. The preset's own mock is already loaded, so the function is replaced on it.
 */
import { AccessibilityInfo } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

/**
 * @param open presses the control that opens the layer
 * @param insideId the testID of the layer's content, which goes away once it has closed
 * @param closeId the testID of the control that closes it: the sheet's round close button, or `action-sheet-cancel` for an action sheet
 */
export async function focusAfterClosing(open: () => Promise<unknown>, insideId: string, closeId = 'sheet-close'): Promise<string | undefined> {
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
    await screen.findByTestId(insideId);
    // Focus moves into the sheet as it rises; only the return to the opener is watched here.
    await waitFor(() => expect(focus).toHaveBeenCalled());
    focus.mockClear();

    await fireEvent.press(screen.getByTestId(closeId));
    await waitFor(() => expect(screen.queryByTestId(insideId)).toBeNull());
    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
    const view = views[(focus.mock.calls[0][0] as number) - 1] as { props?: { testID?: string } } | undefined;
    return view?.props?.testID;
  } finally {
    handles.mockRestore();
    focus.mockRestore();
  }
}
