import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { screen } from '@testing-library/react-native';

import { renderWithHosts } from '@/ui/overlays/testing';

import * as kit from '..';
import { stories } from '../stories';

const FOLDER = join(__dirname, '..');

describe('the kit exports what the Wave B modules need', () => {
  it.each([
    'CursorList',
    'ModalDetail',
    'PersonHeader',
    'OutBackCard',
    'FactsCard',
    'ApprovalRoute',
    'ApproveBar',
    'RejectSheet',
    'useUndoableAction',
    'StatusPill',
    'StaffPicker',
    'ParticipantList',
    'QrCard',
    'QrScanner',
    'FormScreen',
    'applyFieldErrors',
    'useSubmit',
    'CollapsingItem',
  ])('exports %s', (name) => {
    expect(typeof (kit as Record<string, unknown>)[name]).toBe('function');
  });

  it('exports the stories for the gallery', () => {
    expect(Array.isArray(kit.stories)).toBe(true);
    expect(kit.workflowStories).toBe(kit.stories);
  });
});

describe('the folder keeps the rules of the brief', () => {
  const files = readdirSync(FOLDER).filter((name) => /\.(ts|tsx)$/.test(name));

  it('has one file per component, as the brief lists them', () => {
    for (const name of [
      'index.ts',
      'types.ts',
      'CursorList.tsx',
      'ModalDetail.tsx',
      'PersonHeader.tsx',
      'OutBackCard.tsx',
      'FactsCard.tsx',
      'ApprovalRoute.tsx',
      'ApproveBar.tsx',
      'RejectSheet.tsx',
      'useUndoableAction.ts',
      'StatusPill.tsx',
      'StaffPicker.tsx',
      'ParticipantList.tsx',
      'QrCard.tsx',
      'QrScanner.tsx',
      'FormScreen.tsx',
      'formErrors.ts',
      'useSubmit.ts',
      'CollapsingItem.tsx',
      'stories.tsx',
    ]) {
      expect(files).toContain(name);
    }
    expect(readdirSync(FOLDER)).toContain('README.md');
    expect(readdirSync(FOLDER)).toContain('__tests__');
  });

  it('never imports src/modules, and none of its files imports the API client (the data comes in through props)', () => {
    for (const name of files) {
      const source = readFileSync(join(FOLDER, name), 'utf8');
      expect(source).not.toMatch(/from '@\/modules/);
      expect(source).not.toMatch(/from '@\/lib\/api'/);
    }
  });

  it('has no hard-coded colour except the QR code ink and paper, and the transparent border', () => {
    const allowed = new Map([
      ['QrCard.tsx', ['#000000', '#FFFFFF']],
    ]);
    for (const name of files) {
      const source = readFileSync(join(FOLDER, name), 'utf8')
        // Comments may talk about colours: only code counts.
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      const found = source.match(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/g) ?? [];
      const permitted = allowed.get(name) ?? [];
      for (const colour of found) expect(permitted).toContain(colour.toUpperCase());
    }
  });

  it('has every file of the kit mentioned in the README, with one example per export', () => {
    const readme = readFileSync(join(FOLDER, 'README.md'), 'utf8');
    for (const name of [
      'CursorList',
      'ModalDetail',
      'PersonHeader',
      'OutBackCard',
      'FactsCard',
      'ApprovalRoute',
      'ApproveBar',
      'RejectSheet',
      'useUndoableAction',
      'StatusPill',
      'StaffPicker',
      'ParticipantList',
      'QrCard',
      'QrScanner',
      'FormScreen',
      'applyFieldErrors',
      'useSubmit',
      'CollapsingItem',
    ]) {
      expect(readme).toContain(`### ${name}`);
      // One example per export: a code block follows its heading before the next heading.
      const section = readme.split(`### ${name}`)[1].split(/\n#{2,3} /)[0];
      expect(section).toMatch(/```tsx?/);
    }
    for (const type of ['Person', 'Step', 'Can']) expect(readme).toContain(type);
  });
});

describe('the stories', () => {
  const visual = [
    'StatusPill',
    'PersonHeader',
    'OutBackCard',
    'FactsCard',
    'ApprovalRoute',
    'ApproveBar',
    'RejectSheet',
    'CollapsingItem',
    'CursorList',
    'ModalDetail',
    'StaffPicker',
    'ParticipantList',
    'QrCard',
    'QrScanner',
    'FormScreen',
  ];

  it('has one for every visual component, with unique ids that start with the folder name', () => {
    const titles = stories.map((story) => story.title);
    for (const name of visual) expect(titles).toContain(name);
    const ids = stories.map((story) => story.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^workflow-/);
  });

  it.each(stories.map((story) => [story.title, story] as const))('%s renders', async (_title, story) => {
    await renderWithHosts(story.render());
    expect(screen.toJSON()).not.toBeNull();
  });
});
