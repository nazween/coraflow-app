import React from 'react';
import { BackHandler, Keyboard, Platform, Text, TextInput } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { advance, renderWithHosts, resetAllOverlays, withHosts } from '@/ui/overlays/testing';
import { SCHEMES, flat } from '@/ui/primitives/testing';
import { NAV_BAR_HEIGHT } from '@/ui';
import { duration } from '@/ui/theme';

import { DISCARD_MESSAGE, DISCARD_TITLE, FormScreen, type FormScreenProps } from '../FormScreen';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the Sheet's own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const EXIT = duration.sheet + 60;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function Form(props: Partial<FormScreenProps>) {
  return (
    <SafeAreaInsetsContext.Provider value={{ top: 47, bottom: 34, left: 0, right: 0 }}>
      <FormScreen title="New exit pass" onClose={jest.fn()} submitLabel="Send for approval" onSubmit={jest.fn()} {...props}>
        <TextInput accessibilityLabel="Purpose" />
        <Text>Fields</Text>
      </FormScreen>
    </SafeAreaInsetsContext.Provider>
  );
}

describe.each(SCHEMES)('FormScreen in %s', (scheme, colors) => {
  it('has a bar with Cancel and the title, the fields in a scroll area, and a primary button', async () => {
    await renderWithHosts(<Form footnote="Your head of department sees this first." />, { scheme });

    expect(screen.getByRole('header', { name: 'New exit pass' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByText('Fields')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeTruthy();
    expect(screen.getByText('Your head of department sees this first.')).toBeTruthy();
    expect(flat(screen.getByTestId('form-screen').props.style).backgroundColor).toBe(colors.bg);
    expect(flat(screen.getByTestId('form-screen-bar').props.style).paddingTop).toBe(47);
  });

  it('keeps the primary button sticky below the scroll area, in its own footer', async () => {
    await renderWithHosts(<Form />, { scheme });
    const footer = screen.getByTestId('form-screen-footer');
    expect(screen.getByTestId('form-screen-scroll')).toBeTruthy();
    // The primary button is in the footer, not in the scroll area, so it stays on screen while the fields scroll.
    expect(within(footer).getByRole('button', { name: 'Send for approval' })).toBeTruthy();
    expect(within(screen.getByTestId('form-screen-scroll')).queryByRole('button', { name: 'Send for approval' })).toBeNull();
    expect(flat(footer.props.style).borderTopColor).toBe(colors.sep);
    expect(flat(footer.props.style).backgroundColor).toBe(colors.bg);
    // The home indicator's room is the bottom inset while the keyboard is down.
    expect(flat(footer.props.style).paddingBottom).toBe(34);
  });

  it('lets the keyboard push the footer up and keeps taps working while it is open', async () => {
    await renderWithHosts(<Form />, { scheme });
    const scroll = screen.getByTestId('form-screen-scroll');
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroll.props.keyboardDismissMode).toBe(Platform.OS === 'ios' ? 'interactive' : 'on-drag');
  });
});

describe('submit and its states', () => {
  it('calls onSubmit when the primary button is pressed', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Form onSubmit={onSubmit} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Send for approval' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows a spinner and ignores presses while submitting, and turns Cancel off', async () => {
    const onSubmit = jest.fn();
    const onClose = jest.fn();
    await renderWithHosts(<Form onSubmit={onSubmit} onClose={onClose} submitting />);

    expect(screen.getByRole('button', { name: 'Send for approval' }).props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Send for approval' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cancel' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('has a disabled primary button on request', async () => {
    const onSubmit = jest.fn();
    await renderWithHosts(<Form onSubmit={onSubmit} submitDisabled />);
    expect(screen.getByRole('button', { name: 'Send for approval' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Send for approval' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('the discard question', () => {
  it('closes at once when nothing was changed', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Form onClose={onClose} dirty={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(DISCARD_TITLE)).toBeNull();
  });

  it('asks first when the form is dirty, and stays when the person keeps editing', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Form onClose={onClose} dirty />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText(DISCARD_TITLE)).toBeTruthy();
    expect(screen.getByText(DISCARD_MESSAGE)).toBeTruthy();
    expect(DISCARD_TITLE).toBe('Discard your changes?');
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Keep editing' }));
    await advance(EXIT);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(DISCARD_TITLE)).toBeNull();
  });

  it('closes after the person agrees to discard', async () => {
    const onClose = jest.fn();
    await renderWithHosts(<Form onClose={onClose} dirty />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Discard' }));
    await advance(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks only once when Cancel is pressed twice quickly', async () => {
    await renderWithHosts(<Form dirty />);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    // The question is open, so the bar behind it is hidden from screen readers; a second press still reaches the button.
    await fireEvent.press(screen.getByTestId('form-screen-close', { includeHiddenElements: true }));
    expect(await screen.findAllByText(DISCARD_TITLE)).toHaveLength(1);
  });

  it('says its own words when it is given them', async () => {
    await renderWithHosts(
      <Form dirty discard={{ title: 'Leave this pass?', message: 'It has not been sent.', confirmLabel: 'Leave', cancelLabel: 'Stay' }} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Leave this pass?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stay' })).toBeTruthy();
  });

  it('asks the same question when the Android back button is pressed on a dirty form', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    const onClose = jest.fn();
    await renderWithHosts(<Form onClose={onClose} dirty />);

    const handler = add.mock.calls.find(([event]) => event === 'hardwareBackPress')![1] as () => boolean | null | undefined;
    let swallowed: boolean | null | undefined;
    await act(async () => {
      swallowed = handler();
    });
    expect(swallowed).toBe(true);
    expect(await screen.findByText(DISCARD_TITLE)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('lets the router handle back on a clean form: no handler is registered', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    await renderWithHosts(<Form dirty={false} />);
    // The hosts register one of their own (the sheet host); the form must not add a second.
    const before = add.mock.calls.filter(([event]) => event === 'hardwareBackPress').length;
    await act(async () => {
      jest.advanceTimersByTime(10);
    });
    expect(add.mock.calls.filter(([event]) => event === 'hardwareBackPress').length).toBe(before);
  });

  it('ignores the Android back button while the form is being sent, dirty or not', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    const onClose = jest.fn();
    await renderWithHosts(<Form onClose={onClose} dirty submitting />);

    const handler = add.mock.calls.filter(([event]) => event === 'hardwareBackPress').at(-1)![1] as () => boolean | null | undefined;
    let swallowed: boolean | null | undefined;
    await act(async () => {
      swallowed = handler();
    });
    expect(swallowed).toBe(true);
    await advance(EXIT);
    expect(screen.queryByText(DISCARD_TITLE)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('holds the Android back button on a clean form too while it is being sent', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    const onClose = jest.fn();
    const view = await renderWithHosts(<Form onClose={onClose} />);
    const before = add.mock.calls.filter(([event]) => event === 'hardwareBackPress').length;
    await view.rerender(withHosts(<Form onClose={onClose} submitting />));
    const calls = add.mock.calls.filter(([event]) => event === 'hardwareBackPress');
    expect(calls.length).toBe(before + 1);
    let swallowed: boolean | null | undefined;
    await act(async () => {
      swallowed = (calls.at(-1)![1] as () => boolean | null | undefined)();
    });
    expect(swallowed).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stops asking for back once the form is clean again', async () => {
    const remove = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(() => ({ remove }));
    const view = await renderWithHosts(<Form dirty />);
    await view.rerender(withHosts(<Form dirty={false} />));
    expect(remove).toHaveBeenCalled();
  });
});

describe('the keyboard', () => {
  it('drops the home indicator room from the footer while the keyboard is up', async () => {
    const listeners: Record<string, () => void> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: () => void) => {
      listeners[event] = listener;
      return { remove: jest.fn() };
    }) as never);
    await renderWithHosts(<Form />);
    const footer = () => flat(screen.getByTestId('form-screen-footer').props.style);
    expect(footer().paddingBottom).toBe(34);

    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    await act(async () => listeners[show]());
    expect(footer().paddingBottom).toBe(12);

    await act(async () => listeners[hide]());
    expect(footer().paddingBottom).toBe(34);
  });

  it('pads the screen by the keyboard height only, not by the keyboard plus the bar above it', async () => {
    // Every listener is kept: the form and React Native's KeyboardAvoidingView both listen to the same events.
    const listeners: Record<string, ((event: unknown) => void)[]> = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, listener: (event: unknown) => void) => {
      (listeners[event] ??= []).push(listener);
      return { remove: jest.fn() };
    }) as never);
    await renderWithHosts(<Form />);

    // A 852 pt phone with a 47 pt top inset: the view under the bar starts at 47 + the bar's height and runs to the bottom.
    const SCREEN = 852;
    const KEYBOARD = 336;
    const top = 47 + NAV_BAR_HEIGHT;
    const avoider = () => screen.getByTestId('form-screen-keyboard');
    await act(async () => {
      fireEvent(avoider(), 'layout', {
        persist: () => undefined,
        nativeEvent: { layout: { x: 0, y: top, width: 390, height: SCREEN - top } },
      });
    });
    expect(flat(avoider().props.style).paddingBottom).toBe(0);

    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const event = {
      duration: 0,
      easing: 'keyboard',
      startCoordinates: { screenX: 0, screenY: SCREEN, width: 390, height: KEYBOARD },
      endCoordinates: { screenX: 0, screenY: SCREEN - KEYBOARD, width: 390, height: KEYBOARD },
    };
    await act(async () => {
      for (const listener of listeners[show] ?? []) listener(event);
    });
    expect(flat(avoider().props.style).paddingBottom).toBe(KEYBOARD);
  });
});
