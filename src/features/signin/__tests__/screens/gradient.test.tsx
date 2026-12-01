import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { act, screen } from '@testing-library/react-native';

import { getPinProfile } from '@/lib/auth';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { BRAND_GRADIENT } from '../../brand';
import { BrandBackdrop } from '../../components/BrandBackdrop';
import { ForcedPasswordScreen } from '../../screens/ForcedPasswordScreen';
import { ForcedPinScreen } from '../../screens/ForcedPinScreen';
import { ForgotPasswordScreen } from '../../screens/ForgotPasswordScreen';
import { PinScreen } from '../../screens/PinScreen';
import { SignInScreen } from '../../screens/SignInScreen';

/**
 * The page behind every sign-in screen is the brand gradient, and nothing opaque lies above it (TestFlight build 209 showed a
 * flat light grey page: the native stack painted its container over a gradient drawn behind it). The native container cannot
 * be seen from here, so these tests pin the other half: each screen draws the gradient itself, as the lowest layer of its own
 * root, filling the screen, with no background of its own anywhere above it except the white card and the bar's two buttons.
 */

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
}));

jest.mock('@/lib/auth', () => ({
  getPinProfile: jest.fn(),
  signInWithPassword: jest.fn(),
  signInWithPin: jest.fn(),
  completeFirstLoginPassword: jest.fn(),
  chooseNewPin: jest.fn(),
  signOut: jest.fn(),
  isBiometricEnabled: jest.fn(async () => false),
  isBiometricAvailable: jest.fn(async () => false),
  unlockWithBiometrics: jest.fn(),
  useIsSharedDevice: jest.fn(() => false),
  useSession: jest.fn(() => ({ signOutReason: null })),
  clearSignOutReason: jest.fn(),
  acceptLogin: jest.fn(),
  isPhoneSharedMode: jest.fn(() => false),
}));

beforeEach(() => {
  (getPinProfile as jest.Mock).mockResolvedValue({ staffId: 'TEST0001', name: 'Test Person' });
});

/** One host element of the rendered tree, as the test renderer prints it. */
interface Node {
  type: string;
  props: Record<string, unknown>;
  children: (Node | string)[] | null;
}

function tree(): Node[] {
  const json = screen.toJSON() as unknown as Node | Node[] | null;
  return json === null ? [] : Array.isArray(json) ? json : [json];
}

function findByTestId(nodes: (Node | string)[], testID: string): Node | null {
  for (const node of nodes) {
    if (typeof node === 'string') continue;
    if (node.props.testID === testID) return node;
    const inside = findByTestId(node.children ?? [], testID);
    if (inside) return inside;
  }
  return null;
}

/** True when the element paints a background of its own (anything but none or "transparent"). */
function paintsBackground(node: Node): boolean {
  return ['style', 'contentContainerStyle'].some((key) => {
    const background = (StyleSheet.flatten(node.props[key] as StyleProp<ViewStyle>) as ViewStyle | undefined)?.backgroundColor;
    return background !== undefined && background !== null && background !== 'transparent';
  });
}

/**
 * The elements drawn above the first child of `root` (the backdrop) that paint a background. The white card is a deliberate
 * one and its inside is not looked at; the bar's buttons are small glass chips over the gradient, so they are skipped too.
 */
function backgroundsAboveBackdrop(root: Node): string[] {
  const found: string[] = [];
  const visit = (node: Node | string, inBar: boolean) => {
    if (typeof node === 'string') return;
    const id = typeof node.props.testID === 'string' ? node.props.testID : '';
    if (id.endsWith('-card')) return;
    const bar = inBar || id.endsWith('-bar');
    if (bar && node.props.accessibilityRole === 'button') return;
    if (paintsBackground(node)) found.push(id || node.type);
    (node.children ?? []).forEach((child) => visit(child, bar));
  };
  (root.children ?? []).slice(1).forEach((child) => visit(child, false));
  return found;
}

const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };

const SCREENS: [string, string, React.ReactElement][] = [
  ['the sign-in page', 'signin-screen', <SignInScreen key="a" />],
  ['the PIN screen', 'pin-screen', <PinScreen key="b" />],
  ['forgot password', 'forgot-screen', <ForgotPasswordScreen key="c" />],
  ['the forced password screen', 'forced-password-screen', <ForcedPasswordScreen key="d" />],
  ['the forced PIN screen', 'forced-pin-screen', <ForcedPinScreen key="e" />],
];

describe.each(SCHEMES)('the gradient behind every sign-in screen, in the %s scheme', (scheme) => {
  describe.each(SCREENS)('%s', (_name, testID, element) => {
    const draw = async () => {
      await renderThemed(element, { scheme });
      await act(async () => {});
      const root = findByTestId(tree(), testID);
      if (!root) throw new Error(`${testID} was not rendered`);
      return root;
    };

    it('draws the gradient as the first and lowest child of its own root, so it is the bottom layer', async () => {
      const root = await draw();
      const first = root.children?.[0] as Node;
      expect(first.props.testID).toBe('brand-backdrop');
      // The page that holds the card and the logo comes after it, so it is drawn above.
      expect((root.children ?? []).length).toBeGreaterThan(1);
    });

    it('fills the whole screen, in the website\'s colours, the same in both schemes', async () => {
      await draw();
      const backdrop = screen.getByTestId('brand-backdrop', { includeHiddenElements: true });
      const gradient = screen.getByTestId('brand-backdrop-gradient', { includeHiddenElements: true });
      expect(flat(backdrop.props.style)).toMatchObject(FILL);
      expect(flat(gradient.props.style)).toMatchObject(FILL);
      expect(gradient.props.colors).toEqual(BRAND_GRADIENT.colors);
      expect(gradient.props.locations).toEqual(BRAND_GRADIENT.locations);
      expect(gradient.props.start).toEqual({ x: 0, y: 0 });
      expect(gradient.props.end).toEqual({ x: 1, y: 1 });
    });

    it('has no opaque layer of any kind above the gradient, except the white card and the bar\'s two buttons', async () => {
      const root = await draw();
      // The frame's own root is clear too: the gradient is not hidden by the view that holds it.
      expect(paintsBackground(root)).toBe(false);
      expect(backgroundsAboveBackdrop(root)).toEqual([]);
    });

    it('keeps the gradient out of the way of touches and screen readers', async () => {
      await draw();
      const backdrop = screen.getByTestId('brand-backdrop', { includeHiddenElements: true });
      expect(backdrop.props.pointerEvents).toBe('none');
      expect(backdrop.props.accessibilityElementsHidden).toBe(true);
      expect(backdrop.props.importantForAccessibility).toBe('no-hide-descendants');
    });
  });
});

describe.each(SCHEMES)('the PIN screen before it knows who this is, in the %s scheme', (scheme) => {
  // A returning person goes from the front door's gradient to the PIN screen, which waits a moment for the phone to say who
  // they are (and, with nobody to show, sends them on to the password form). That frame must be the gradient too, or the page
  // flashes the flat coral the (auth) layout leaves behind the stack.
  const expectBackdropFirstAndFilling = () => {
    const root = findByTestId(tree(), 'pin-screen');
    if (!root) throw new Error('pin-screen was not rendered');
    expect((root.children?.[0] as Node).props.testID).toBe('brand-backdrop');
    expect(paintsBackground(root)).toBe(false);
    expect(flat(root.props.style as StyleProp<ViewStyle>)).toMatchObject({ flex: 1 });
    const backdrop = screen.getByTestId('brand-backdrop', { includeHiddenElements: true });
    const gradient = screen.getByTestId('brand-backdrop-gradient', { includeHiddenElements: true });
    expect(flat(backdrop.props.style)).toMatchObject(FILL);
    expect(flat(gradient.props.style)).toMatchObject(FILL);
    expect(gradient.props.colors).toEqual(BRAND_GRADIENT.colors);
  };

  it('draws the gradient while the profile is still on its way', async () => {
    (getPinProfile as jest.Mock).mockReturnValue(new Promise(() => {}));
    await renderThemed(<PinScreen />, { scheme });
    await act(async () => {});
    expect(screen.queryByTestId('pin-screen-card')).toBeNull();
    expectBackdropFirstAndFilling();
  });

  it('draws the gradient when there is nobody to show and it sends the person to the password form', async () => {
    (getPinProfile as jest.Mock).mockResolvedValue(null);
    await renderThemed(<PinScreen />, { scheme });
    await act(async () => {});
    expect(screen.queryByTestId('pin-screen-card')).toBeNull();
    expectBackdropFirstAndFilling();
  });
});

describe('the helper that looks for an opaque layer above the gradient', () => {
  it('finds a flat grey page laid over the gradient, the way build 209 looked', async () => {
    await renderThemed(
      <View testID="page" style={{ flex: 1 }}>
        <BrandBackdrop />
        <View testID="grey-page" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgb(242, 242, 242)' }]} />
      </View>,
    );
    const root = findByTestId(tree(), 'page') as Node;
    expect(backgroundsAboveBackdrop(root)).toEqual(['grey-page']);
  });

  it('finds an opaque wrapper that holds the content, not only a sibling', async () => {
    await renderThemed(
      <View testID="page" style={{ flex: 1 }}>
        <BrandBackdrop />
        <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
          <View testID="content" />
        </View>
      </View>,
    );
    const root = findByTestId(tree(), 'page') as Node;
    expect(backgroundsAboveBackdrop(root)).toHaveLength(1);
  });

  it('passes a page whose layers above the gradient are all clear', async () => {
    await renderThemed(
      <View testID="page" style={{ flex: 1 }}>
        <BrandBackdrop />
        <View style={{ flex: 1, backgroundColor: 'transparent' }}>
          <View testID="content" />
        </View>
      </View>,
    );
    const root = findByTestId(tree(), 'page') as Node;
    expect(backgroundsAboveBackdrop(root)).toEqual([]);
  });
});
