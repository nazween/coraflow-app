import { render, screen } from '@testing-library/react-native';

import { iconNames } from '@/ui/Icon';

import { stories } from '../stories';
import { SCHEMES, themed } from '../testing';

describe('the primitives gallery', () => {
  it('has a story for each primitive, with unique ids and titles', () => {
    expect(stories.map((story) => story.title)).toEqual(['Text', 'Icon', 'Glass', 'PressableScale', 'Badge', 'Button']);
    expect(new Set(stories.map((story) => story.id)).size).toBe(stories.length);
    for (const story of stories) expect(story.id).toMatch(/^primitives-[a-z-]+$/);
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

    it('shows every icon in the icon story, and every button variant in the button story', async () => {
      await render(themed(stories.find((s) => s.title === 'Icon')!.render(), { scheme }));
      for (const name of iconNames) expect(screen.getByText(name)).toBeTruthy();
      await screen.unmount();
      await render(themed(stories.find((s) => s.title === 'Button')!.render(), { scheme }));
      for (const label of ['primary', 'secondary', 'tinted', 'danger', 'Sign in with a passkey']) {
        expect(screen.getAllByText(label).length).toBeGreaterThan(0);
      }
      expect(screen.getAllByText('Recommended').length).toBeGreaterThan(0);
    });
  });
});
