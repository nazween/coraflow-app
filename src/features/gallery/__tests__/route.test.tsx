import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import GalleryRoute from '@/app/dev/gallery';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('expo-router', () => {
  const router = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
  return {
    Redirect: jest.fn(() => null),
    useRouter: () => router,
    __router: router,
  };
});

const expoRouter = jest.requireMock('expo-router') as {
  Redirect: jest.Mock;
  __router: { back: jest.Mock; replace: jest.Mock; canGoBack: jest.Mock };
};

const globals = globalThis as unknown as { __DEV__: boolean };
const dev = globals.__DEV__;
afterEach(() => {
  globals.__DEV__ = dev;
});

describe('the /dev/gallery route', () => {
  it('shows the gallery in a development build', async () => {
    globals.__DEV__ = true;
    await render(<GalleryRoute />);
    expect(expoRouter.Redirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('gallery-list')).toBeTruthy();
    expect(screen.getByTestId('gallery-row-signature-sky')).toBeTruthy();
  });

  it('is hidden in a release build: it goes back to the home screen and shows no gallery', async () => {
    globals.__DEV__ = false;
    await render(<GalleryRoute />);
    expect(expoRouter.Redirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/' }), undefined);
    expect(screen.queryByTestId('gallery')).toBeNull();
    expect(screen.queryByTestId('gallery-list')).toBeNull();
  });

  it('closes with the router: back when there is a screen to go back to, home when there is not', async () => {
    globals.__DEV__ = true;
    await render(<GalleryRoute />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close the gallery' }));
    expect(expoRouter.__router.back).toHaveBeenCalledTimes(1);
    expoRouter.__router.canGoBack.mockReturnValueOnce(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Close the gallery' }));
    expect(expoRouter.__router.replace).toHaveBeenCalledWith('/');
  });
});
