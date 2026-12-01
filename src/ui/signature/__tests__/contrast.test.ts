/**
 * The colour pairs the signature pieces put together, in both schemes. The theme's own contrast test holds the token
 * pairs; this one names the pairs these components use, so a change of surface in a component is caught here.
 */
import { contrastRatio, darkColors, lightColors, type Colors } from '@/ui/theme';

const SCHEMES: [string, Colors][] = [
  ['light', lightColors],
  ['dark', darkColors],
];

describe.each(SCHEMES)('signature pieces in %s', (_scheme, c) => {
  const over = (foreground: string, background: string, under = c.card) => contrastRatio(foreground, background, under);

  it('keeps the text of a Widget, a Tile and a quick action at 4.5:1 or more on their surfaces', () => {
    // Widget: the name (text), the number (lagoon) and the caption and unit (muted) on the card, and on the page for the
    // proposed variant, which has no fill.
    for (const surface of [c.card, c.bg]) {
      expect(over(c.text, surface)).toBeGreaterThanOrEqual(4.5);
      expect(over(c.lagoon, surface)).toBeGreaterThanOrEqual(4.5);
      expect(over(c.muted, surface)).toBeGreaterThanOrEqual(4.5);
    }
    // The Tile's name sits on the page; the quick action's on its card.
    expect(over(c.text, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(over(c.lagoon, c.card)).toBeGreaterThanOrEqual(4.5);
    // The pressed card colours keep the text readable while held.
    expect(over(c.lagoon, c.pressedCard)).toBeGreaterThanOrEqual(4.5);
    expect(over(c.muted, c.pressedCard)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the icons of the pieces at 3:1 or more on their squares', () => {
    expect(over(c.skyInk, c.skyTint)).toBeGreaterThanOrEqual(3);
    expect(over(c.coralInk, c.sand)).toBeGreaterThanOrEqual(3);
    expect(over(c.lagoon, c.fill)).toBeGreaterThanOrEqual(3);
    expect(over(c.lagoon, c.card)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the gauge fills at 3:1 or more on the track, and the tick visible on it', () => {
    for (const ink of [c.tealInk, c.coralInk, c.danger]) expect(over(ink, c.fill2)).toBeGreaterThanOrEqual(3);
    expect(over(c.lineStrong, c.fill2)).toBeGreaterThanOrEqual(2);
  });

  it('keeps the numeral of an error card, the muted en dash, readable', () => {
    expect(over(c.muted, c.card)).toBeGreaterThanOrEqual(4.5);
  });
});
