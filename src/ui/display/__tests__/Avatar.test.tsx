import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { configureHeldToken, configureTestToken, forgetTestToken, portalAddress, portalSource } from '@/lib/api/testing/portalToken';
import { contrastRatio, type Colors } from '@/ui/theme';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Avatar, avatarToneFor, initialsOf, type AvatarTone } from '../Avatar';
import { iconElement } from '../testing';

/** The initials are hidden from screen readers (the avatar is decoration unless it has a label). */
const HIDDEN = { includeHiddenElements: true };

describe('initialsOf', () => {
  it('takes the first letter of the first and the last word, in capitals', () => {
    expect(initialsOf('Alex Example')).toBe('AE');
    expect(initialsOf('sam jordan sample')).toBe('SS');
    expect(initialsOf('  robin   test  ')).toBe('RT');
  });

  it('gives one letter for one word and nothing for nothing', () => {
    expect(initialsOf('Kim')).toBe('K');
    expect(initialsOf('')).toBe('');
    expect(initialsOf('   ')).toBe('');
  });

  it('keeps a whole character, not half of one', () => {
    expect(initialsOf('émile test')).toBe('ÉT');
  });
});

describe('avatarToneFor', () => {
  it('is stable for a name and always one of the four tones', () => {
    const tones: AvatarTone[] = ['sky', 'pink', 'teal', 'sand'];
    for (const name of ['Alex Example', 'Sam Sample', 'Robin Test', 'Kim Demo', 'x']) {
      expect(tones).toContain(avatarToneFor(name));
      expect(avatarToneFor(name)).toBe(avatarToneFor(name));
    }
  });

  it('varies across a list of names', () => {
    const seen = new Set(['Alex Example', 'Sam Sample', 'Robin Test', 'Kim Demo', 'Jo Placeholder', 'Pat Fixture'].map(avatarToneFor));
    expect(seen.size).toBeGreaterThan(1);
  });
});

const TONE_LOOK: { tone: AvatarTone; fill: keyof Colors; ink: keyof Colors }[] = [
  { tone: 'sky', fill: 'skyTint', ink: 'skyInk' },
  { tone: 'pink', fill: 'pinkTint', ink: 'lagoon' },
  { tone: 'teal', fill: 'tealTint', ink: 'tealInk' },
  { tone: 'sand', fill: 'sand', ink: 'coralInk' },
];

describe.each(SCHEMES)('Avatar in %s', (scheme, colors) => {
  it.each([
    [44, 15],
    [64, 23],
    [76, 27],
  ] as const)('size %d is a round disc with %d pt initials', async (size, fontSize) => {
    await renderThemed(<Avatar name="Alex Example" size={size} />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style)).toMatchObject({
      width: size,
      height: size,
      borderRadius: size / 2,
      flexShrink: 0,
    });
    expect(flat(screen.getByText('AE', HIDDEN).props.style)).toMatchObject({ fontSize });
  });

  it('is 44 pt by default', async () => {
    await renderThemed(<Avatar name="Alex Example" />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style)).toMatchObject({ width: 44, height: 44 });
  });

  it.each(TONE_LOOK)('tone $tone: $ink initials on $fill', async ({ tone, fill, ink }) => {
    await renderThemed(<Avatar name="Alex Example" tone={tone} />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors[fill]);
    expect(flat(screen.getByText('AE', HIDDEN).props.style).color).toBe(colors[ink]);
    expect(contrastRatio(colors[ink], colors[fill], colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it('picks its tone from the name when none is given', async () => {
    const look = TONE_LOOK.find((entry) => entry.tone === avatarToneFor('Sam Sample'))!;
    await renderThemed(<Avatar name="Sam Sample" />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors[look.fill]);
  });

  it('shows the given initials instead of the ones from the name', async () => {
    await renderThemed(<Avatar name="Alex Example" initials="Z" />, { scheme });
    expect(screen.getByText('Z', HIDDEN)).toBeTruthy();
    expect(screen.queryByText('AE', HIDDEN)).toBeNull();
  });

  it('shows a person glyph when there is neither a name nor a picture', async () => {
    await renderThemed(<Avatar />, { scheme });
    expect(iconElement('me').props).toMatchObject({ width: 22, height: 22 });
  });

  it('keeps the initials inside the circle: the text size stops at 1.2', async () => {
    await renderThemed(<Avatar name="Alex Example" size={76} />, { scheme });
    const initials = screen.getByText('AE', HIDDEN);
    expect(initials.props.allowFontScaling).toBe(true);
    expect(initials.props.maxFontSizeMultiplier).toBe(1.2);
  });

  it('shows a picture when it has one, and the initials when the picture fails to load', async () => {
    await renderThemed(<Avatar name="Alex Example" uri="https://example.invalid/a.jpg" size={64} />, { scheme });
    const image = screen.getByTestId('mock-image', { includeHiddenElements: true });
    expect(image.props.source).toEqual({ uri: 'https://example.invalid/a.jpg' });
    expect(flat(image.props.style)).toMatchObject({ width: 64, height: 64 });
    expect(screen.queryByText('AE', HIDDEN)).toBeNull();
    await fireEvent(image, 'error');
    expect(screen.queryByTestId('mock-image', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText('AE', HIDDEN)).toBeTruthy();
  });

  it('tries a new picture after one that failed', async () => {
    await renderThemed(<Avatar name="Alex Example" uri="https://example.invalid/a.jpg" />, { scheme });
    await fireEvent(screen.getByTestId('mock-image', { includeHiddenElements: true }), 'error');
    expect(screen.getByText('AE', HIDDEN)).toBeTruthy();
    await screen.rerender(<Avatar name="Alex Example" uri="https://example.invalid/b.jpg" />);
    expect(screen.getByTestId('mock-image', { includeHiddenElements: true }).props.source).toEqual({ uri: 'https://example.invalid/b.jpg' });
  });

  it('treats an empty or missing picture address as no picture', async () => {
    await renderThemed(<Avatar name="Alex Example" uri="" />, { scheme });
    expect(screen.queryByTestId('mock-image', { includeHiddenElements: true })).toBeNull();
    await screen.rerender(<Avatar name="Alex Example" uri={null} />);
    expect(screen.getByText('AE', HIDDEN)).toBeTruthy();
  });

  it('can have a coral-to-pink gradient ring with a gap in the card colour', async () => {
    await renderThemed(<Avatar name="Alex Example" size={76} ring />, { scheme });
    const ring = screen.getByTestId('avatar', { includeHiddenElements: true });
    expect(ring.props.colors).toEqual(['#F3955F', '#F1A0C0']);
    expect(ring.props.start).toEqual({ x: 0, y: 0 });
    expect(ring.props.end).toEqual({ x: 1, y: 1 });
    // 76 + 3 + 3 on each side for the gap, and 3 for the ring: 76 + 12 = 88 wide.
    expect(flat(ring.props.style)).toMatchObject({ padding: 3, borderRadius: 44 });
    expect(flat(screen.getByTestId('avatar-ring-gap', { includeHiddenElements: true }).props.style)).toMatchObject({
      padding: 3,
      borderRadius: 41,
      backgroundColor: colors.card,
    });
    expect(flat(screen.getByTestId('avatar-disc', { includeHiddenElements: true }).props.style)).toMatchObject({ width: 76, height: 76 });
    expect(screen.getByText('AE', HIDDEN)).toBeTruthy();
  });

  it('has no ring unless asked', async () => {
    await renderThemed(<Avatar name="Alex Example" />, { scheme });
    expect(screen.queryByTestId('mock-gradient', { includeHiddenElements: true })).toBeNull();
  });

  it('is hidden from screen readers unless it has a label', async () => {
    await renderThemed(<Avatar name="Alex Example" />, { scheme });
    expect(screen.queryByText('AE')).toBeNull();
    expect(screen.getByTestId('avatar', { includeHiddenElements: true }).props.accessible).toBe(false);
    await screen.unmount();
    await renderThemed(<Avatar name="Alex Example" accessibilityLabel="Photo of Alex" />, { scheme });
    expect(screen.getByRole('image', { name: 'Photo of Alex' })).toBeTruthy();
    await screen.unmount();
    await renderThemed(<Avatar name="Alex Example" ring accessibilityLabel="Your photo" />, { scheme });
    expect(screen.getByRole('image', { name: 'Your photo' })).toBeTruthy();
  });

  it('takes a style for placement', async () => {
    await renderThemed(<Avatar name="Alex Example" style={{ marginEnd: 9 }} />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style).marginEnd).toBe(9);
    await screen.unmount();
    await renderThemed(<Avatar name="Alex Example" ring style={{ marginEnd: 9 }} />, { scheme });
    expect(flat(screen.getByTestId('avatar', { includeHiddenElements: true }).props.style).marginEnd).toBe(9);
  });
});

describe('Avatar picture on the portal', () => {
  beforeEach(() => configureTestToken());
  afterEach(() => forgetTestToken());

  it('loads a picture that is a path on the portal as an absolute address with the bearer, and shows the initials until then', async () => {
    const held = configureHeldToken();
    await renderThemed(<Avatar name="Alex Example" uri="uploads/avatars/test-1.png" />);
    expect(screen.getByText('AE', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('mock-image', HIDDEN)).toBeNull();

    await act(async () => held.release());
    const image = await screen.findByTestId('mock-image', HIDDEN);
    expect(image.props.source).toEqual(portalSource('uploads/avatars/test-1.png'));
    expect(screen.queryByText('AE', HIDDEN)).toBeNull();
  });

  it('loads an absolute address on the portal with the bearer', async () => {
    await renderThemed(<Avatar name="Alex Example" uri={portalAddress('storage/avatars/test-2.png')} />);
    const image = await screen.findByTestId('mock-image', HIDDEN);
    expect(image.props.source).toEqual(portalSource('storage/avatars/test-2.png'));
  });

  it('never sends the bearer to another host (a Google picture): it is loaded as it is, with no header', async () => {
    await renderThemed(<Avatar name="Alex Example" uri="https://lh3.googleusercontent.example.test/a/test=s96" />);
    const image = screen.getByTestId('mock-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: 'https://lh3.googleusercontent.example.test/a/test=s96' });
    expect(image.props.source).not.toHaveProperty('headers');
  });
});
