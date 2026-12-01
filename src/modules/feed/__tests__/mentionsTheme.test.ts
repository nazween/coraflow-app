/**
 * The emerald of the guest-mentions card and its medals, against the surfaces they are drawn on, in both schemes: text at 4.5:1 and
 * the bar (a graphic) at 3:1, the way the theme's own contrast test holds the rest of the palette.
 */
import { colorsFor } from '@/ui/theme/color';
import { contrastRatio, parseColor } from '@/ui/theme/contrast';

import { medalColors, mentionsColors } from '../components/mentionsTheme';

const SCHEMES = ['light', 'dark'] as const;

describe.each(SCHEMES)('the emerald, in the %s scheme', (scheme) => {
  const emerald = mentionsColors[scheme];
  const surface = colorsFor(scheme);

  it('has an ink that reads on the card, on its own tint and on the grey chips', () => {
    expect(contrastRatio(emerald.ink, surface.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald.ink, emerald.tint, surface.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(emerald.ink, surface.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the leader bar at 3:1 against the card, on a track that is a readable translucent colour', () => {
    expect(contrastRatio(emerald.bar, surface.card)).toBeGreaterThanOrEqual(3);
    expect(parseColor(emerald.track).a).toBeLessThan(0.5);
  });

  it('holds the header text at 4.5:1 on both stops of the gradient', () => {
    for (const stop of [emerald.headerFrom, emerald.headerTo]) {
      expect(contrastRatio(emerald.headerInk, stop)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(emerald.headerInkSoft, stop)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('holds the chip text at 4.5:1 on the chip', () => {
    expect(contrastRatio(emerald.chipInk, emerald.chipFill)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the text on the card readable: the name, the muted department and the place number', () => {
    expect(contrastRatio(surface.text, surface.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(surface.muted, surface.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(surface.muted, surface.card)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the medals', () => {
  it.each(['gold', 'silver', 'bronze'] as const)('holds the number of the %s medal at 4.5:1 on both stops', (name) => {
    const medal = medalColors[name];
    expect(contrastRatio(medal.ink, medal.from)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(medal.ink, medal.to)).toBeGreaterThanOrEqual(4.5);
  });

  it('has the same keys in both schemes of the emerald', () => {
    expect(Object.keys(mentionsColors.dark).sort()).toEqual(Object.keys(mentionsColors.light).sort());
  });
});
