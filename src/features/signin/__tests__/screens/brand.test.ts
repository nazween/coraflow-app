import { contrastRatio } from '@/ui/theme';

import { BRAND_GRADIENT, BUTTON_GRADIENT, BUTTON_INK, METRICS, WEB } from '../../brand';

describe('the gradient of the website\'s page', () => {
  it('is coral, pink and light blue at 0, 50 and 100 %, from the top left corner to the bottom right one (CSS 135deg)', () => {
    expect([...BRAND_GRADIENT.colors]).toEqual(['#F3955F', '#F1A0C0', '#A0DBF8']);
    expect([...BRAND_GRADIENT.locations]).toEqual([0, 0.5, 1]);
    expect(BRAND_GRADIENT.start).toEqual({ x: 0, y: 0 });
    expect(BRAND_GRADIENT.end).toEqual({ x: 1, y: 1 });
  });

  it('gives the button the first two colours at the same angle', () => {
    expect([...BUTTON_GRADIENT.colors]).toEqual(['#F3955F', '#F1A0C0']);
    expect(BUTTON_GRADIENT.start).toEqual({ x: 0, y: 0 });
    expect(BUTTON_GRADIENT.end).toEqual({ x: 1, y: 1 });
  });
});

describe('the ink on the page keeps 4.5:1 (it is the same in both colour schemes, so it is checked once)', () => {
  it.each([
    ['the card title', WEB.ink, WEB.white],
    ['a label, "Remember me", the method names', WEB.label, WEB.white],
    ['the subtitle, a hint, the "or" line, the footer, a placeholder', WEB.muted, WEB.white],
    ['"Forgot password?"', WEB.link, WEB.white],
    ['the prefix chip', WEB.chipInk, WEB.chipFill],
    ['the prefix in the menu, selected', WEB.chipInk, WEB.white],
    ['an error banner', WEB.dangerInk, WEB.errorFill],
    ['a field error under a field', WEB.dangerInk, WEB.white],
    ['a note banner', WEB.label, WEB.noteFill],
    ['a locked-PIN banner', WEB.warnInk, WEB.warnFill],
    ['the selected segment', WEB.ink, WEB.white],
    ['the segment that is not chosen', WEB.label, WEB.track],
    ['the disabled "PIN locked" segment', WEB.disabled, WEB.track],
    ['the label of the gradient button on coral', BUTTON_INK, BUTTON_GRADIENT.colors[0]],
    ['the label of the gradient button on pink', BUTTON_INK, BUTTON_GRADIENT.colors[1]],
    ['the small buttons over the gradient', WEB.ink, '#FFFFFF'],
  ])('%s', (_name, ink, surface) => {
    expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows why the button label is black: white on coral is below 3:1, and coral never carries white text', () => {
    expect(contrastRatio('#FFFFFF', BUTTON_GRADIENT.colors[0])).toBeLessThan(3);
    expect(contrastRatio(BUTTON_INK, BUTTON_GRADIENT.colors[0])).toBeGreaterThan(9);
  });

  it('keeps the borders that mark a field or a button visible: 3:1 for the method buttons, which have no other edge', () => {
    expect(contrastRatio(WEB.methodBorder, WEB.white)).toBeGreaterThanOrEqual(3);
  });
});

describe('the sizes', () => {
  it('make every target 44 pt, and the card a card on an iPad', () => {
    expect(METRICS.hit).toBe(44);
    expect(METRICS.fieldHeight).toBeGreaterThanOrEqual(44);
    expect(METRICS.segHeight).toBeGreaterThanOrEqual(44);
    expect(METRICS.methodHeight).toBeGreaterThanOrEqual(44);
    expect(METRICS.cardMaxWidth).toBe(448);
  });
});
