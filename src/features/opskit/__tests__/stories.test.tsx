import { act } from '@testing-library/react-native';

import { advance, renderWithHosts, resetAllOverlays } from '@/ui/overlays/testing';
import { SCHEMES } from '@/ui/primitives/testing';

import * as kit from '../index';
import { stories } from '../stories';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@shopify/react-native-skia', () => require('../testing/skiaFake').skiaModule);

beforeEach(() => jest.useFakeTimers({ now: Date.UTC(2026, 10, 22, 9, 5) }));
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.useRealTimers();
});

describe('the operations kit gallery', () => {
  it('has a story for each piece, with unique ids, and is exported from the folder index', () => {
    expect(stories.map((story) => story.title)).toEqual([
      'SignaturePad',
      'PeriodStepper and MonthStepper',
      'BarChart and LineChart',
      'StatGrid',
      'ExportButton',
      'PhotoStrip',
      'useLiveQuery',
      'useDraft and useDebouncedCallback',
      'Period and legacy date helpers',
    ]);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^opskit-[a-z-]+$/);
    expect(kit.opskitStories).toBe(stories);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await renderWithHosts(story.render(), { scheme });
        await advance(500);
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });
});
