/** The icon set: its names and shapes against the approved mockup, and how Icon draws them in light and dark. */
import fs from 'node:fs';
import path from 'node:path';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { ThemeProvider, darkColors, lightColors } from '@/ui/theme';

import { DEFAULT_STROKE, ICON_GRID, Icon, iconNames, iconShapes, iconStroke, isIconName, type IconName } from '..';

const MOCKUP = path.resolve(__dirname, '../../../../design/mockups/a-lagoon-glass/index.html');
const html = fs.readFileSync(MOCKUP, 'utf8');

/** The 29 apps of the mockup's launcher, in its order (the APPS array). */
const LAUNCHER_ICONS: IconName[] = [
  'wifi', 'exit', 'gate', 'buggy', 'map', 'ticket', 'sparkle', 'cal', 'board', 'bed', 'book', 'coins', 'menu',
  'hk', 'clip', 'shield', 'boat', 'building', 'tasks', 'calcheck',
  'people', 'briefcase', 'chart', 'starbubble', 'trophy',
  'idcard', 'gear', 'lock', 'history',
];

// --- reading the mockup's sprite ------------------------------------------------------------------------------

const attrs = (text: string): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const match of text.matchAll(/([\w-]+)="([^"]*)"/g)) found[match[1]] = match[2];
  return found;
};

const paintOf = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  if (value === 'currentColor') return 'ink';
  if (value === '#fff') return 'cutout';
  return value === 'none' ? 'none' : value.toUpperCase();
};

interface SpriteSymbol {
  viewBox: string;
  shapes: Record<string, unknown>[];
}

function readSprite(): Map<string, SpriteSymbol> {
  const sprite = new Map<string, SpriteSymbol>();
  for (const [, id, viewBox, body] of html.matchAll(/<symbol id="i-([^"]+)" viewBox="([^"]+)">(.*?)<\/symbol>/g)) {
    const shapes: Record<string, unknown>[] = [];
    const groups: Record<string, string>[] = [{}];
    for (const [, closing, tag, rest] of body.matchAll(/<(\/?)(path|circle|rect|ellipse|g)\b([^>]*?)\/?>/g)) {
      if (tag === 'g') {
        if (closing) groups.pop();
        else groups.push({ ...groups[groups.length - 1], ...attrs(rest) });
        continue;
      }
      const a = { ...groups[groups.length - 1], ...attrs(rest) };
      const fill = paintOf(a.fill);
      const stroke = paintOf(a.stroke);
      const style = {
        ...(fill && fill !== 'none' ? { fill } : {}),
        ...(stroke && stroke !== 'ink' ? { stroke } : {}),
        ...(a['stroke-width'] ? { strokeWidth: Number(a['stroke-width']) } : {}),
        ...(a['stroke-dasharray'] ? { dash: a['stroke-dasharray'] } : {}),
      };
      const n = (key: string) => Number(a[key]);
      if (tag === 'path') shapes.push({ type: 'path', d: a.d, ...style });
      if (tag === 'circle') shapes.push({ type: 'circle', cx: n('cx'), cy: n('cy'), r: n('r'), ...style });
      if (tag === 'rect') shapes.push({ type: 'rect', x: n('x'), y: n('y'), width: n('width'), height: n('height'), rx: n('rx'), ...style });
      if (tag === 'ellipse') shapes.push({ type: 'ellipse', cx: n('cx'), cy: n('cy'), rx: n('rx'), ry: n('ry'), ...style });
    }
    sprite.set(id, { viewBox, shapes });
  }
  return sprite;
}

const sprite = readSprite();

// --- reading what Icon rendered -------------------------------------------------------------------------------

type Json = ReactTestRendererJSON;

function descendants(node: Json | Json[] | null, types: string[]): Json[] {
  if (!node) return [];
  const list = Array.isArray(node) ? node : [node];
  const found: Json[] = [];
  const visit = (item: Json) => {
    if (types.includes(item.type)) found.push(item);
    for (const child of item.children ?? []) if (typeof child !== 'string') visit(child);
  };
  list.forEach(visit);
  return found;
}

const SHAPES = ['RNSVGPath', 'RNSVGCircle', 'RNSVGRect', 'RNSVGEllipse'];

/** react-native-svg hands the host an ARGB integer; null means "none". */
function hex(paint: unknown): string | null {
  if (paint === null || paint === undefined) return null;
  const { payload } = paint as { payload: number };
  return `#${(payload & 0xffffff).toString(16).padStart(6, '0').toUpperCase()}`;
}

async function draw(element: React.ReactElement, scheme: 'light' | 'dark' = 'light') {
  await render(<ThemeProvider scheme={scheme}>{element}</ThemeProvider>);
  const tree = screen.toJSON() as Json;
  return { tree, shapes: descendants(tree, SHAPES) };
}

// --- tests ----------------------------------------------------------------------------------------------------

describe('the icon table against the mockup', () => {
  it("has exactly the mockup's 90 symbols, with the same names and order", () => {
    expect(sprite.size).toBe(90);
    expect(iconNames).toEqual([...sprite.keys()]);
  });

  it('draws every symbol on the 24 x 24 grid', () => {
    expect(ICON_GRID).toBe(24);
    for (const [name, symbol] of sprite) expect([name, symbol.viewBox]).toEqual([name, '0 0 24 24']);
  });

  it('holds every shape of every symbol unchanged: path data, geometry, fills, strokes, widths and dashes', () => {
    for (const [name, symbol] of sprite) {
      expect([name, iconShapes[name as IconName]]).toEqual([name, symbol.shapes]);
    }
  });

  it('contains the 29 launcher icons', () => {
    expect(LAUNCHER_ICONS).toHaveLength(29);
    expect(new Set(LAUNCHER_ICONS).size).toBe(29);
    for (const name of LAUNCHER_ICONS) expect(isIconName(name)).toBe(true);
    // The same names, in the same order, as the mockup's APPS array lists.
    const apps = html.slice(html.indexOf('const APPS = ['), html.indexOf('const APP_LINKS'));
    const fromMockup = [...apps.matchAll(/\['[^']+', '([a-z-]+)', '/g)].map((m) => m[1]);
    expect(fromMockup).toEqual(LAUNCHER_ICONS);
  });

  it("keeps the mockup's own stroke widths", () => {
    expect(DEFAULT_STROKE).toBe(1.75);
    expect(iconShapes['x-circle'][1]).toMatchObject({ strokeWidth: 2 });
    expect(iconStroke).toEqual({ art: 1.5, tile: 1.6, regular: 1.75, pill: 2, strong: 2.2, heavy: 2.4, badge: 2.6 });
  });

  it('isIconName tells a name from anything else', () => {
    expect(isIconName('chev-r')).toBe(true);
    expect(isIconName('chevron-right')).toBe(false);
    expect(isIconName('toString')).toBe(false);
  });

  it('an unknown name is a type error', () => {
    // @ts-expect-error "teleport" is not in the IconName union.
    const bad: IconName = 'teleport';
    expect(isIconName(bad)).toBe(false);
  });
});

describe.each([
  ['light', lightColors],
  ['dark', darkColors],
] as const)('Icon in %s', (scheme, colors) => {
  it("draws in the theme's text colour by default, in a 24 pt box", async () => {
    const { tree, shapes } = await draw(<Icon name="home" />, scheme);
    expect(tree.props).toMatchObject({ width: 24, height: 24, vbWidth: 24, vbHeight: 24 });
    expect(shapes).toHaveLength(1);
    expect(hex(shapes[0].props.stroke)).toBe(colors.text.toUpperCase());
    expect(hex(shapes[0].props.fill)).toBeNull();
    expect(shapes[0].props.strokeWidth).toBe(1.75);
  });

  it("takes a colour, a size and a stroke width, by number or by the mockup's names", async () => {
    const first = await draw(<Icon name="chev-r" size={18} color="#112233" strokeWidth="strong" />, scheme);
    expect(first.tree.props).toMatchObject({ width: 18, height: 18 });
    expect(hex(first.shapes[0].props.stroke)).toBe('#112233');
    expect(first.shapes[0].props.strokeWidth).toBe(2.2);
    await screen.unmount();
    const second = await draw(<Icon name="chev-r" strokeWidth={3} />, scheme);
    expect(second.shapes[0].props.strokeWidth).toBe(3);
  });

  it('fills the "-f" icons with the icon colour and cuts their lines out in the card colour', async () => {
    const { shapes } = await draw(<Icon name="feed-f" color="#0B3B4A" />, scheme);
    expect(hex(shapes[0].props.fill)).toBe('#0B3B4A');
    expect(hex(shapes[0].props.stroke)).toBe('#0B3B4A');
    expect(hex(shapes[1].props.stroke)).toBe(colors.card.toUpperCase());
    await screen.unmount();
    const explicit = await draw(<Icon name="feed-f" color="#0B3B4A" cutoutColor="#FF0000" />, scheme);
    expect(hex(explicit.shapes[1].props.stroke)).toBe('#FF0000');
  });

  it('draws the cross of x-circle at its own width, and the circle without an outline', async () => {
    const { shapes } = await draw(<Icon name="x-circle" color="#A4B0BC" strokeWidth={2.6} />, scheme);
    expect(hex(shapes[0].props.fill)).toBe('#A4B0BC');
    expect(shapes[0].props.stroke).toBeNull();
    expect(shapes[1].props.strokeWidth).toBe(2);
    expect(hex(shapes[1].props.stroke)).toBe(colors.card.toUpperCase());
  });

  it('keeps the brand colours of the Google mark whatever the icon colour is', async () => {
    const { shapes } = await draw(<Icon name="google" color="#FF00FF" />, scheme);
    expect(shapes.map((s) => hex(s.props.fill))).toEqual(['#4285F4', '#34A853', '#FBBC05', '#EA4335']);
  });

  it('passes a dash pattern through as numbers', async () => {
    const { shapes } = await draw(<Icon name="circle-dash" />, scheme);
    expect(shapes[0].props.strokeDasharray).toEqual([3, 3.2]);
  });

  it('draws every icon without throwing', async () => {
    for (const name of iconNames) {
      const { shapes } = await draw(<Icon name={name} />, scheme);
      expect(shapes.length).toBe(iconShapes[name].length);
      await screen.unmount();
    }
  });

  it('is hidden from screen readers unless it has a label', async () => {
    const decorative = await draw(<Icon name="bell" />, scheme);
    expect(decorative.tree.props).toMatchObject({
      accessible: false,
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    });
    await screen.unmount();
    const labelled = await draw(<Icon name="bell" accessibilityLabel="Notifications" />, scheme);
    expect(labelled.tree.props).toMatchObject({ accessible: true, accessibilityRole: 'image', accessibilityLabel: 'Notifications' });
    expect(screen.getByLabelText('Notifications')).toBeTruthy();
  });

  it('gets a test id from its name, or the one it is given', async () => {
    await draw(<Icon name="gear" />, scheme);
    expect(screen.getByTestId('icon-gear', { includeHiddenElements: true })).toBeTruthy();
    await screen.unmount();
    await draw(<Icon name="gear" testID="settings-icon" />, scheme);
    expect(screen.getByTestId('settings-icon', { includeHiddenElements: true })).toBeTruthy();
  });
});
