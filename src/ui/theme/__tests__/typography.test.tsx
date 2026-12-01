/**
 * The owner's type rule (build 209), checked over the whole kit with the bundled fonts loaded: the brand serif (Quiche
 * Sans) is for the large screen title and the Home greeting only, and everything else is Roboto.
 *
 * It renders every story of every kit folder (the dev gallery's own list), reads the fonts off the rendered text, and
 * fails if a piece of text outside those two places is in the brand serif. A source scan backs it up for the components a
 * story does not reach.
 */
import fs from 'fs';
import path from 'path';

import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { stories as controlsStories } from '@/ui/controls/stories';
import { stories as displayStories } from '@/ui/display/stories';
import { stories as feedbackStories } from '@/ui/feedback/stories';
import { stories as layoutStories } from '@/ui/layout/stories';
import { renderWithHosts } from '@/ui/overlays/testing';
import { stories as overlayStories } from '@/ui/overlays/stories';
import { stories as primitivesStories } from '@/ui/primitives/stories';
import { themed } from '@/ui/primitives/testing';
import { stories as signatureStories } from '@/ui/signature/stories';

import { BRAND_FAMILIES, loadFonts } from '../fonts';

jest.mock('expo-font', () => ({ loadAsync: jest.fn(async () => undefined) }));

const GROUPS = [
  ['primitives', primitivesStories],
  ['layout', layoutStories],
  ['display', displayStories],
  ['controls', controlsStories],
  ['overlays', overlayStories],
  ['feedback', feedbackStories],
  ['signature', signatureStories],
] as const;

/** Where the brand serif may appear, by the testID of the element the text sits in. */
const DISPLAY_HOMES = ['nav-bar-large-title', 'sky-greeting-text'];
const DISPLAY = BRAND_FAMILIES.display;
const LARGE_TITLE_SIZE = 34;
/** The gallery story that shows all ten roles in a row. */
const TYPE_SPECIMEN_STORY = 'primitives-text';

interface Json {
  type: string;
  props: Record<string, unknown>;
  children: (Json | string)[] | null;
}

interface TextNode {
  family: string | undefined;
  size: number | undefined;
  /** The testIDs of the nodes around it, outermost first. */
  around: string[];
}

function textNodes(node: Json | Json[] | null, around: string[] = []): TextNode[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child) => textNodes(child, around));
  const found: TextNode[] = [];
  if (node.type === 'Text' || node.type === 'TextInput') {
    const style = StyleSheet.flatten(node.props.style as never) as { fontFamily?: string; fontSize?: number } | undefined;
    found.push({ family: style?.fontFamily, size: style?.fontSize, around });
  }
  const next = typeof node.props.testID === 'string' ? [...around, node.props.testID] : around;
  for (const child of node.children ?? []) if (typeof child !== 'string') found.push(...textNodes(child, next));
  return found;
}

/** Every family seen across the stories, to show the test is not passing on an empty tree. */
const seen = new Map<string, number>();

beforeAll(async () => {
  await act(async () => {
    await loadFonts();
  });
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe.each(['light', 'dark'] as const)('typography across the kit in %s', (scheme) => {
  describe.each(GROUPS)('%s stories', (group, stories) => {
    it.each(stories.map((story) => [story.title, story] as const))('%s uses the brand serif only for the large title and the greeting', async (_title, story) => {
      if (group === 'overlays') await renderWithHosts(story.render(), { scheme });
      else await render(themed(story.render(), { scheme }));
      await act(async () => {
        jest.advanceTimersByTime(600);
      });

      const nodes = textNodes(screen.toJSON() as Json | Json[] | null);
      for (const node of nodes) if (node.family) seen.set(node.family, (seen.get(node.family) ?? 0) + 1);

      const display = nodes.filter((node) => node.family === DISPLAY);
      for (const node of display) {
        expect(node.size).toBe(LARGE_TITLE_SIZE);
        // The Text story lists every type role, so its largeTitle line is a specimen, not a use.
        if (story.id !== TYPE_SPECIMEN_STORY) expect(node.around.some((id) => DISPLAY_HOMES.includes(id))).toBe(true);
      }
      if (story.id === TYPE_SPECIMEN_STORY) expect(display).toHaveLength(1);
      // Whatever else is drawn is Roboto (or an unstyled native text), never another face.
      const roboto = [BRAND_FAMILIES.regular, BRAND_FAMILIES.medium, BRAND_FAMILIES.semibold];
      for (const node of nodes) {
        if (node.family === undefined || node.family === DISPLAY) continue;
        expect(roboto).toContain(node.family);
      }
    });
  });
});

describe('what the kit shows', () => {
  it('has the brand serif on the large title and the greeting, and all three Roboto weights elsewhere', () => {
    // Filled in by the tests above (this file runs them first).
    expect(seen.get(BRAND_FAMILIES.display)).toBeGreaterThanOrEqual(2);
    expect(seen.get(BRAND_FAMILIES.regular)).toBeGreaterThan(0);
    expect(seen.get(BRAND_FAMILIES.medium)).toBeGreaterThan(0);
    expect(seen.get(BRAND_FAMILIES.semibold)).toBeGreaterThan(0);
    expect([...seen.keys()].sort()).toEqual(Object.values(BRAND_FAMILIES).sort());
  });
});

describe('the kit source', () => {
  const root = path.resolve(__dirname, '../..');

  function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'testing' ? [] : sourceFiles(full);
      return /\.tsx?$/.test(entry.name) && !/^stories\.tsx$/.test(entry.name) ? [full] : [];
    });
  }

  it('asks for the display role (largeTitle) in the NavBar and the Sky greeting and nowhere else', () => {
    const users = sourceFiles(root)
      .filter((file) => !file.includes(`${path.sep}theme${path.sep}`))
      .filter((file) => /role=["']largeTitle["']|role:\s*["']largeTitle["']|type\.largeTitle|typeSpecs\.largeTitle|fonts\.display|\.display\./.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file).split(path.sep).join('/'))
      .sort();
    expect(users).toEqual(['layout/NavBar.tsx', 'signature/Sky.tsx']);
  });

  it('names no font family or weight of its own: faces come from the theme', () => {
    const offenders = sourceFiles(root)
      .filter((file) => !file.includes(`${path.sep}theme${path.sep}`))
      .filter((file) => /Quiche|Mallory|Roboto-|fontFamily:\s*['"]/.test(fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')))
      .map((file) => path.relative(root, file).split(path.sep).join('/'));
    expect(offenders).toEqual([]);
  });
});
