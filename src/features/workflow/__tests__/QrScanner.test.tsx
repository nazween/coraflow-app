import React from 'react';
import { AppState, Linking, type AppStateStatus } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { SCHEMES, renderThemed, themed } from '@/ui/primitives/testing';
import { setHapticsEnabled } from '@/ui/theme';

import { CAMERA_PURPOSE, QrScanner, SCAN_DEBOUNCE_MS, type QrScannerProps } from '../QrScanner';

const permissionsMock = useCameraPermissions as unknown as jest.Mock;
const originalPermissions = permissionsMock.getMockImplementation();

const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
const undetermined = { status: 'undetermined', granted: false, canAskAgain: true, expires: 'never' };
const denied = { status: 'denied', granted: false, canAskAgain: false, expires: 'never' };

function permission(value: object | null) {
  const request = jest.fn(async () => value);
  permissionsMock.mockImplementation(() => [value, request, jest.fn(async () => value)]);
  return request;
}

beforeEach(() => {
  jest.useFakeTimers();
  setHapticsEnabled(true);
  permission(granted);
});
afterEach(() => {
  permissionsMock.mockImplementation(originalPermissions as never);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

const camera = () => screen.getByTestId('qr-scanner-camera');
const scan = async (data: string | undefined) => {
  await act(async () => {
    camera().props.onBarcodeScanned({ data, type: 'qr' });
  });
};

function Scanner(props: Partial<QrScannerProps>) {
  return <QrScanner onCode={jest.fn()} onManualEntry={jest.fn()} {...props} />;
}

describe.each(SCHEMES)('QrScanner in %s', (scheme) => {
  it('scans only QR codes with the back camera, torch off', async () => {
    await renderThemed(<Scanner />, { scheme });
    expect(camera().props).toMatchObject({ facing: 'back', enableTorch: false, barcodeScannerSettings: { barcodeTypes: ['qr'] } });
    expect(screen.getByText('Point the camera at the QR code.')).toBeTruthy();
  });

  it('asks in words before it asks the system: what the camera is for, and a button', async () => {
    const request = permission(undetermined);
    await renderThemed(<Scanner />, { scheme });

    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();
    expect(screen.getByText('Scan with the camera')).toBeTruthy();
    expect(screen.getByText(CAMERA_PURPOSE)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Allow camera' }));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('can say its own words before it asks', async () => {
    permission(undetermined);
    await renderThemed(<Scanner purpose="Scan the pass at the gate." />, { scheme });
    expect(screen.getByText('Scan the pass at the gate.')).toBeTruthy();
  });

  it('shows a denied state with "Open Settings" and "Type the number instead"', async () => {
    permission(denied);
    const onManualEntry = jest.fn();
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderThemed(<Scanner onManualEntry={onManualEntry} />, { scheme });

    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();
    expect(screen.getByText('Camera access is off')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(openSettings).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Type the number instead' }));
    expect(onManualEntry).toHaveBeenCalledTimes(1);
  });

  it('reads the permission again when the app comes back from Settings, and starts the camera once it is on', async () => {
    // The hook as expo-camera has it: the answer is read once, and again only when the third value is called.
    const reread = jest.fn();
    permissionsMock.mockImplementation(() => {
      const [value, setValue] = React.useState<object>(denied);
      return [
        value,
        jest.fn(async () => value),
        async () => {
          reread();
          setValue(granted);
          return granted;
        },
      ];
    });
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((event: string, listener: (state: AppStateStatus) => void) => {
      if (event === 'change') listeners.push(listener);
      return { remove: jest.fn() };
    }) as never);
    await renderThemed(<Scanner />, { scheme });
    expect(screen.getByText('Camera access is off')).toBeTruthy();
    expect(listeners.length).toBeGreaterThan(0);

    // Going to the background does not ask; coming back does.
    await act(async () => {
      for (const listener of listeners) listener('background');
    });
    expect(reread).not.toHaveBeenCalled();
    await act(async () => {
      for (const listener of [...listeners]) listener('active');
    });
    expect(reread).toHaveBeenCalled();
    expect(screen.queryByText('Camera access is off')).toBeNull();
    expect(camera()).toBeTruthy();
  });

  it('does not listen for the app coming back once the camera is allowed', async () => {
    const add = jest.spyOn(AppState, 'addEventListener');
    await renderThemed(<Scanner />, { scheme });
    expect(camera()).toBeTruthy();
    expect(add.mock.calls.filter(([event]) => event === 'change')).toHaveLength(0);
  });

  it('offers "Type the number instead" before the question too, and while it scans', async () => {
    const onManualEntry = jest.fn();
    permission(undetermined);
    await renderThemed(<Scanner onManualEntry={onManualEntry} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'Type the number instead' }));
    await screen.unmount();

    permission(granted);
    await renderThemed(<Scanner onManualEntry={onManualEntry} />, { scheme });
    await fireEvent.press(screen.getByRole('button', { name: 'Type the number instead' }));
    expect(onManualEntry).toHaveBeenCalledTimes(2);
  });

  it('shows a spinner, and no camera, while the permission is still being read', async () => {
    permission(null);
    await renderThemed(<Scanner />, { scheme });
    expect(screen.getByTestId('spinner', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();
  });

  it('has a torch button that turns the torch on and off and says which', async () => {
    await renderThemed(<Scanner />, { scheme });
    expect(camera().props.enableTorch).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Turn the torch on' }));
    expect(camera().props.enableTorch).toBe(true);
    expect(screen.getByRole('button', { name: 'Turn the torch off' }).props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Turn the torch off' }));
    expect(camera().props.enableTorch).toBe(false);
  });
});

describe('what it reports', () => {
  it('reports a code once, with a success haptic, and trims it', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);
    await scan('  GP-TEST-0001  ');

    expect(onCode).toHaveBeenCalledTimes(1);
    expect(onCode).toHaveBeenCalledWith('GP-TEST-0001');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('reports a code held in front of the camera once, however often the camera sees it', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);

    // The camera sees the same code every 300 ms for ten seconds: still one report.
    for (let i = 0; i < 33; i += 1) {
      await scan('GP-TEST-0001');
      await advance(300);
    }
    expect(onCode).toHaveBeenCalledTimes(1);
  });

  it('reports the same code again once it has been out of sight for 2 seconds', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);
    await scan('GP-TEST-0001');
    await advance(SCAN_DEBOUNCE_MS - 100);
    await scan('GP-TEST-0001');
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(SCAN_DEBOUNCE_MS).toBe(2000);

    // Seen again at 1.9 s renewed the window, so 1.9 s later it is still the same sighting.
    await advance(SCAN_DEBOUNCE_MS - 100);
    await scan('GP-TEST-0001');
    expect(onCode).toHaveBeenCalledTimes(1);

    await advance(SCAN_DEBOUNCE_MS + 100);
    await scan('GP-TEST-0001');
    expect(onCode).toHaveBeenCalledTimes(2);
  });

  it('reports a different code at once', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);
    await scan('GP-TEST-0001');
    await advance(100);
    await scan('GP-TEST-0002');
    expect(onCode).toHaveBeenNthCalledWith(1, 'GP-TEST-0001');
    expect(onCode).toHaveBeenNthCalledWith(2, 'GP-TEST-0002');
  });

  it('ignores an empty reading', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);
    await scan('   ');
    await scan(undefined);
    expect(onCode).not.toHaveBeenCalled();
  });

  it('can be told another wait', async () => {
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} debounceMs={500} />);
    await scan('A');
    await advance(600);
    await scan('A');
    expect(onCode).toHaveBeenCalledTimes(2);
  });

  it('plays no haptic when the person turned haptics off', async () => {
    setHapticsEnabled(false);
    const onCode = jest.fn();
    await renderThemed(<Scanner onCode={onCode} />);
    await scan('A');
    expect(onCode).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });
});

describe('the camera goes down when it should', () => {
  /** A navigation object that can be focused and blurred, as a screen of a navigator is. */
  function fakeNavigation() {
    const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
    let focused = true;
    const navigation = {
      isFocused: () => focused,
      addListener: (type: string, listener: () => void) => {
        listeners[type].add(listener);
        return () => listeners[type].delete(listener);
      },
    };
    const set = (value: boolean) =>
      act(async () => {
        focused = value;
        for (const listener of listeners[value ? 'focus' : 'blur']) listener();
      });
    return { navigation, set, listenerCount: () => listeners.focus.size + listeners.blur.size };
  }

  const inNavigator = (navigation: unknown, ui: React.ReactElement) => (
    <NavigationContext.Provider value={navigation as never}>{ui}</NavigationContext.Provider>
  );

  it('unmounts the camera when the screen loses focus, and brings it back, with the torch off, when it returns', async () => {
    const nav = fakeNavigation();
    await renderThemed(inNavigator(nav.navigation, <Scanner />));
    expect(camera()).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Turn the torch on' }));
    expect(camera().props.enableTorch).toBe(true);

    await nav.set(false);
    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();

    await nav.set(true);
    expect(camera()).toBeTruthy();
    expect(camera().props.enableTorch).toBe(false);
  });

  it('does not mount the camera at all on a screen that is not focused yet', async () => {
    const nav = fakeNavigation();
    await nav.set(false);
    await renderThemed(inNavigator(nav.navigation, <Scanner />));
    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();
    await nav.set(true);
    expect(camera()).toBeTruthy();
  });

  it('stops listening to the navigator when it goes away', async () => {
    const nav = fakeNavigation();
    const view = await renderThemed(inNavigator(nav.navigation, <Scanner />));
    expect(nav.listenerCount()).toBe(2);
    await view.unmount();
    expect(nav.listenerCount()).toBe(0);
  });

  it('works with no navigator at all: the camera is on', async () => {
    await renderThemed(<Scanner />);
    expect(camera()).toBeTruthy();
  });

  it('takes the camera down when active is false, and back when it is true', async () => {
    const view = await renderThemed(<Scanner active={false} />);
    expect(screen.queryByTestId('qr-scanner-camera')).toBeNull();
    // The frame and the controls stay, so the screen does not jump.
    expect(screen.getByRole('button', { name: 'Type the number instead' })).toBeTruthy();
    await view.rerender(themed(<Scanner active />));
    expect(camera()).toBeTruthy();
  });
});
