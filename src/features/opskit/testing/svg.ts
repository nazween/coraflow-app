/** Reads what react-native-svg drew, for the chart tests. Only tests import it. */
import { screen } from '@testing-library/react-native';
import type { ReactTestRendererJSON } from 'react-test-renderer';

import { paintHex } from '@/ui/display/testing';

type Json = ReactTestRendererJSON;

/** Every host element of this native type ("RNSVGRect", "RNSVGPath", "RNSVGCircle", "RNSVGLine"), in drawing order. */
export function svgShapes(type: string): Json[] {
  const found: Json[] = [];
  const walk = (node: Json | Json[] | null) => {
    if (!node) return;
    for (const item of Array.isArray(node) ? node : [node]) {
      if (item.type === type) found.push(item);
      for (const child of item.children ?? []) if (typeof child !== 'string') walk(child);
    }
  };
  walk(screen.toJSON());
  return found;
}

/** The "#RRGGBB" fill of a shape, or null for none. */
export function fillOf(shape: Json): string | null {
  return paintHex(shape.props.fill);
}

/** The "#RRGGBB" stroke of a shape, or null for none. */
export function strokeOf(shape: Json): string | null {
  return paintHex(shape.props.stroke);
}
