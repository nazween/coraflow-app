/**
 * Four small drawings the Feed needs and the icon set does not have: a star (the rating), a play mark (on a YouTube
 * thumbnail), three dots (a card's menu) and the Instagram mark (in the place of a picture that cannot load). They are drawn
 * with react-native-svg on the 24-point grid of the icon set, in the colour they are given. The shell's icon set is
 * read-only, so the missing names are reported in the task handoff.
 */
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

interface GlyphProps {
  size?: number;
  color: string;
  testID?: string;
}

/** A five-point star, filled. */
export function StarGlyph({ size = 18, color, testID = 'glyph-star' }: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no-hide-descendants">
      <Path
        d="M12 3.2l2.5 5.3 5.8.8-4.2 4.1 1 5.8L12 16.4l-5.1 2.8 1-5.8-4.2-4.1 5.8-.8z"
        fill={color}
        stroke={color}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** A play triangle, filled. */
export function PlayGlyph({ size = 24, color, testID = 'glyph-play' }: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no-hide-descendants">
      <Path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill={color} />
    </Svg>
  );
}

/** Three dots in a row: "more". */
export function MoreGlyph({ size = 22, color, testID = 'glyph-more' }: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no-hide-descendants">
      <Circle cx={5.5} cy={12} r={1.9} fill={color} />
      <Circle cx={12} cy={12} r={1.9} fill={color} />
      <Circle cx={18.5} cy={12} r={1.9} fill={color} />
    </Svg>
  );
}

/** The Instagram mark: a rounded square, a lens ring and a small dot, drawn as an outline. */
export function InstagramGlyph({ size = 28, color, testID = 'glyph-instagram' }: GlyphProps) {
  return (
    <Svg testID={testID} width={size} height={size} viewBox="0 0 24 24" accessible={false} importantForAccessibility="no-hide-descendants">
      <Rect x={3.5} y={3.5} width={17} height={17} rx={5} fill="none" stroke={color} strokeWidth={1.8} />
      <Circle cx={12} cy={12} r={4} fill="none" stroke={color} strokeWidth={1.8} />
      <Circle cx={17.1} cy={6.9} r={1.15} fill={color} />
    </Svg>
  );
}
