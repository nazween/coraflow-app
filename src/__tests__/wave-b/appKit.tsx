/**
 * Helpers of the Wave B tests that render: open a screen of the whole app as a person, wait until it has settled, and sweep the tree
 * for the accessibility rules (a label or text on every pressable, a role, a touch target of at least 44 pt, no status by colour
 * alone). Like `fakeWaveB.ts`, this file ends with a short self-test that is registered only when Jest runs this very file.
 */
import React from 'react';
import { act, configure, isHiddenFromAccessibility, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { TestInstance } from 'test-renderer';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ModuleManifest } from '@/lib/modules';
import { renderApp, type RoutedHarness } from '@/testing';

import { createWaveBServer, personaMe, runsAsOwnTest, type Persona, type WaveB } from './fakeWaveB';

// ---------------------------------------------------------------------------------------------------------
// Opening a screen
// ---------------------------------------------------------------------------------------------------------

export interface OpenOptions {
  who: Persona;
  href: string;
  manifests: ModuleManifest[];
  /** Runs before the app renders: change the seed of the fake portal. */
  prepare?: (wave: WaveB) => void;
  shared?: boolean;
}

export interface Opened {
  app: RoutedHarness;
  server: ReturnType<typeof createWaveBServer>['server'];
  wave: WaveB;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The whole app, signed in as `who`, with `href` pushed on the stack the way a tile or a link does. */
export async function openScreen(options: OpenOptions): Promise<Opened> {
  configure({ asyncUtilTimeout: 8000 });
  const { server, wave } = createWaveBServer();
  options.prepare?.(wave);
  const app = await renderApp({ server, session: personaMe(options.who), manifests: options.manifests, shared: options.shared });
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(options.href as never);
  });
  await waitFor(() => expect(app.pathname()).toBe(options.href.split('?')[0]));
  await settled(app);
  return { app, server, wave };
}

/** True while the screen still shows a skeleton or a loading state. */
function loadingNow(): boolean {
  return screen.queryAllByTestId(/(^|-)(skeleton|loading)(-|$)/).length > 0;
}

/** Waits until nothing loads any more (two quiet looks in a row), at most about six seconds. */
export async function settled(app: RoutedHarness): Promise<void> {
  let quiet = 0;
  for (let i = 0; i < 40 && quiet < 2; i += 1) {
    await app.flush();
    await sleep(150);
    quiet = loadingNow() ? 0 : quiet + 1;
  }
  await app.flush();
}

// ---------------------------------------------------------------------------------------------------------
// The accessibility sweep
// ---------------------------------------------------------------------------------------------------------

const MIN_TARGET = 44;

export interface Finding {
  /** The test id, or the label, or the text, so that a failure says which control it is. */
  who: string;
  detail: string;
}

export interface SweepResult {
  pressables: number;
  /** A pressable with neither an accessibilityLabel nor any text inside. */
  unlabelled: Finding[];
  /** A pressable that has no accessibilityRole. */
  noRole: Finding[];
  /** A pressable whose declared size, with its hit slop, is under 44 pt in a direction. */
  small: Finding[];
  /** A pressable whose height is not declared (it takes the size of its content): counted, and named for the report. */
  undeclared: number;
  undeclaredNames: string[];
  /** The Pills on the screen (the kit's StatusPill draws one). */
  pills: number;
  /** A Pill without a word or without an icon. */
  pillsNotBoth: Finding[];
  /** A small filled dot or square with no words next to it and no label of its own. */
  colourOnly: Finding[];
}

type Props = Record<string, unknown>;

function textOf(node: TestInstance): string {
  const parts: string[] = [];
  const walk = (current: TestInstance) => {
    for (const child of current.children) {
      if (typeof child === 'string') {
        if (current.type === 'Text') parts.push(child);
      } else {
        walk(child);
      }
    }
  };
  walk(node);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function isPressableHost(node: TestInstance): boolean {
  if (typeof node.type !== 'string') return false;
  const props = node.props as Props;
  // A pressable's host view carries the responder handlers (Pressable, Touchable*) and the click handler.
  return typeof props.onClick === 'function' || typeof props.onResponderRelease === 'function';
}

function nameOf(node: TestInstance): string {
  const props = node.props as Props;
  const label = typeof props.accessibilityLabel === 'string' ? props.accessibilityLabel : typeof props['aria-label'] === 'string' ? (props['aria-label'] as string) : '';
  const own = String(props.testID ?? (label || textOf(node)));
  if (own !== '') return own;
  // No name of its own: say where it sits (the nearest ancestor with a test id) and what it holds.
  let where = '';
  for (let parent = node.parent; parent && where === ''; parent = parent.parent) {
    if (typeof (parent.props as Props).testID === 'string') where = (parent.props as Props).testID as string;
  }
  const inside = node.queryAll((inner) => typeof (inner.props as Props).testID === 'string').map((inner) => (inner.props as Props).testID as string)[0];
  return `(unnamed ${node.type} in ${where || 'the screen'}${inside ? `, holding ${inside}` : ''})`;
}

function sizeOf(props: Props): { height: number | null; width: number | null } {
  const style = (StyleSheet.flatten(props.style as never) ?? {}) as Record<string, unknown>;
  // 0 is what an animated or measured size says before the first layout (jest has none): the same as not declared.
  const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
  const slop = (props.hitSlop ?? null) as number | Record<string, number> | null;
  const slopOf = (a: string, b: string): number => {
    if (typeof slop === 'number') return slop * 2;
    if (slop && typeof slop === 'object') return (slop[a] ?? 0) + (slop[b] ?? 0);
    return 0;
  };
  const best = (...values: (number | null)[]): number | null => {
    const known = values.filter((value): value is number => value !== null);
    return known.length === 0 ? null : Math.max(...known);
  };
  const height = best(num(style.height), num(style.minHeight));
  const width = best(num(style.width), num(style.minWidth));
  return { height: height === null ? null : height + slopOf('top', 'bottom'), width: width === null ? null : width + slopOf('left', 'right') };
}

/** A dot or a swatch: a small, fixed-size, filled view with no children that say anything. */
function isSwatch(node: TestInstance): boolean {
  if (typeof node.type !== 'string' || node.type !== 'View') return false;
  const props = node.props as Props;
  const style = (StyleSheet.flatten(props.style as never) ?? {}) as Record<string, unknown>;
  const { width, height, backgroundColor } = style as { width?: unknown; height?: unknown; backgroundColor?: unknown };
  if (typeof width !== 'number' || typeof height !== 'number' || typeof backgroundColor !== 'string') return false;
  return width <= 16 && height <= 16 && node.children.length === 0 && typeof props.accessibilityLabel !== 'string';
}

function insidePressableWithName(node: TestInstance): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isPressableHost(parent) && (typeof (parent.props as Props).accessibilityLabel === 'string' || textOf(parent) !== '')) return true;
  }
  return false;
}

/**
 * The kit's PressableScale grows its touch area to 44 pt from the size it measures on layout, and jest has no layout. So that the
 * rule is read as it works on a phone, each pressable that listens to layout is told its declared size once, and the hit slop it
 * then asks for is part of the size that is judged.
 */
async function layoutPass(root: TestInstance): Promise<void> {
  const hosts = root.queryAll((node) => typeof node.type === 'string' && isPressableHost(node) && typeof (node.props as Props).onLayout === 'function', { includeSelf: true });
  await act(async () => {
    for (const host of hosts) {
      const props = host.props as Props;
      const { height, width } = sizeOf({ style: props.style });
      if (height === null) continue;
      (props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: width ?? 120, height } } });
    }
  });
}

/** Walks the rendered screen for the rules of the Wave B plan and answers what it found. Hidden elements (under a sheet) are skipped. */
export async function sweep(): Promise<SweepResult> {
  const result: SweepResult = { pressables: 0, unlabelled: [], noRole: [], small: [], undeclared: 0, undeclaredNames: [], pills: 0, pillsNotBoth: [], colourOnly: [] };
  if (screen.root === null) return result;
  await layoutPass(screen.root);
  const root = screen.root as TestInstance;
  const all = root.queryAll(() => true, { includeSelf: true });

  for (const node of all) {
    if (typeof node.type !== 'string' || isHiddenFromAccessibility(node)) continue;
    const props = node.props as Props;

    // A wrapper that is not an accessibility element itself (a field's box that only focuses its input) is the input's business.
    if (isPressableHost(node) && props.accessible !== false) {
      result.pressables += 1;
      const label = typeof props.accessibilityLabel === 'string' ? props.accessibilityLabel.trim() : typeof props['aria-label'] === 'string' ? (props['aria-label'] as string).trim() : '';
      if (label === '' && textOf(node) === '') result.unlabelled.push({ who: nameOf(node), detail: 'no accessibilityLabel and no text' });
      const role = props.accessibilityRole ?? props.role;
      if (role === undefined || role === null || role === '') result.noRole.push({ who: nameOf(node), detail: 'no accessibilityRole' });

      const { height, width } = sizeOf(props);
      if (height === null) {
        result.undeclared += 1;
        result.undeclaredNames.push(nameOf(node));
      }
      else if (height < MIN_TARGET) result.small.push({ who: nameOf(node), detail: `height ${height} pt` });
      if (width !== null && width < MIN_TARGET) result.small.push({ who: nameOf(node), detail: `width ${width} pt` });
    }

    if (isSwatch(node) && !insidePressableWithName(node)) {
      result.colourOnly.push({ who: String(props.testID ?? '(swatch)'), detail: 'a small filled shape with no words and no label' });
    }
  }

  // The kit's Pill (StatusPill draws one): a host view that reads as text, with an icon and a word inside.
  const hasIcon = (node: TestInstance) => node.queryAll((inner) => typeof (inner.props as Props).testID === 'string' && /^icon-/.test((inner.props as Props).testID as string)).length > 0;
  for (const node of all) {
    if (typeof node.type !== 'string' || isHiddenFromAccessibility(node)) continue;
    const props = node.props as Props;
    const named = typeof props.testID === 'string' && /(^|-)pill$/.test(props.testID);
    if (!(named || (props.accessible === true && props.accessibilityRole === 'text' && hasIcon(node)))) continue;
    result.pills += 1;
    if (textOf(node) === '' && typeof props.accessibilityLabel !== 'string') result.pillsNotBoth.push({ who: nameOf(node), detail: 'a pill without a word' });
    else if (!hasIcon(node)) result.pillsNotBoth.push({ who: nameOf(node), detail: 'a pill without an icon' });
  }
  return result;
}

/** One line for the per-screen report. */
export function summaryOf(route: string, who: string, result: SweepResult): string {
  const problems = result.unlabelled.length + result.noRole.length + result.small.length + result.pillsNotBoth.length + result.colourOnly.length;
  return `${route} (${who}): ${result.pressables} pressables, ${result.pills} pills, ${result.undeclared} sized by content${result.undeclared > 0 ? ` (${result.undeclaredNames.join(', ')})` : ''}, ${problems === 0 ? 'no findings' : `${problems} finding(s)`}`;
}


if (runsAsOwnTest('appKit.tsx')) {
  describe('the sweep of the Wave B tests', () => {
    it('finds an unlabelled, small, role-less pressable and passes a clean one', async () => {
      await render(
        <View>
          <Pressable testID="bad-icon" onPress={() => undefined} style={{ width: 30, height: 30 }} />
          <Pressable testID="good" accessibilityRole="button" onPress={() => undefined} style={{ minHeight: 44 }}>
            <Text>Go</Text>
          </Pressable>
        </View>,
      );
      const result = await sweep();
      expect(result.pressables).toBe(2);
      expect(result.unlabelled.map((finding) => finding.who)).toEqual(['bad-icon']);
      expect(result.noRole.map((finding) => finding.who)).toEqual(['bad-icon']);
      expect(result.small.map((finding) => finding.who)).toEqual(['bad-icon', 'bad-icon']);
      expect(summaryOf('/x', 'nobody', result)).toContain('finding(s)');
    });
  });
}
