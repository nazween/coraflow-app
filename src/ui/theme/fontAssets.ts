/**
 * The four font files, found at build time. Each require sits inside its own try block, which Metro treats as an
 * optional dependency: if a file is ever removed from assets/fonts (Quiche Sans is purchase-only, so a store build may
 * have to drop it), the bundle still builds, the entry here is null, and fonts.ts resolves that slot to the system
 * font. Roboto ships under the SIL Open Font Licence (assets/fonts/Roboto-OFL.txt).
 */
import type { FontSource } from 'expo-font';

import type { FontAssets } from './fonts';

function quicheSansMedium(): FontSource | null {
  try {
    return require('../../../assets/fonts/QuicheSans-Medium.otf');
  } catch {
    return null;
  }
}

function robotoRegular(): FontSource | null {
  try {
    return require('../../../assets/fonts/Roboto-Regular.ttf');
  } catch {
    return null;
  }
}

function robotoMedium(): FontSource | null {
  try {
    return require('../../../assets/fonts/Roboto-Medium.ttf');
  } catch {
    return null;
  }
}

function robotoSemiBold(): FontSource | null {
  try {
    return require('../../../assets/fonts/Roboto-SemiBold.ttf');
  } catch {
    return null;
  }
}

export const fontAssets: FontAssets = {
  display: quicheSansMedium(),
  regular: robotoRegular(),
  medium: robotoMedium(),
  semibold: robotoSemiBold(),
};
