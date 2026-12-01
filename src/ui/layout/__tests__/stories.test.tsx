import { render } from '@testing-library/react-native';

import { SCHEMES, themed } from '@/ui/primitives/testing';

import { stories } from '../stories';

describe('the layout gallery', () => {
  it('has a story for each component, with unique ids and titles', () => {
    expect(stories.map((story) => story.title)).toEqual(['Screen', 'Screen with a list', 'NavBar', 'Section', 'Group and Card', 'Row', 'Separator']);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^layout-[a-z-]+$/);
  });

  describe.each(SCHEMES)('in %s', (scheme) => {
    it.each(stories.map((story) => [story.title, story] as const))('renders the %s story without warnings', async (_title, story) => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await render(themed(story.render(), { scheme }));
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        warn.mockRestore();
      }
    });
  });
});
